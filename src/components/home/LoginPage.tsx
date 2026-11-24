"use client";

// Modern Kujiale / Coohom Pure-White Tech Login Page (2-Column Architectural Showcase + Minimal White Card)
import { useState, type FormEvent } from "react";
import type { AuthUser } from "@/lib/auth";
import type { Lang } from "@/lib/home/types";
import { Brand, LangSwitch, useLang } from "./ui";

const COPY = {
  brandName: { en: "Kanshan Home", "zh-Hans": "看山家装", "zh-Hant": "看山家裝", ja: "看山ホーム" },
  brandSub: {
    en: "Cloud 3D Whole-Home Studio · Greater Bay Area Factory Direct",
    "zh-Hans": "云端 3D 全屋家装工作台 · 大湾区工厂直采",
    "zh-Hant": "雲端 3D 全屋家裝工作台 · 大灣區工廠直採",
    ja: "クラウド 3D 全室スタジオ · 大湾区工場直結",
  },
  showcaseTag: {
    en: "Cloud 3D Interior Workbench",
    "zh-Hans": "云端 3D 全屋设计工作台",
    "zh-Hant": "雲端 3D 全屋設計工作台",
    ja: "クラウド 3D インテリアスタジオ",
  },
  showcaseHeadline: {
    en: "Design in 3D, audit every cost, source direct from Foshan",
    "zh-Hans": "3D 实时漫游设计，到岸总价透明核算，源头工厂一键直采",
    "zh-Hant": "3D 即時漫遊設計，到岸總價透明核算，源頭工廠一鍵直採",
    ja: "3D設計・透明見積・工場直結を一つのワークベンチで",
  },
  tryDemo: { en: "Try demo home", "zh-Hans": "免登录体验示范屋", "zh-Hant": "免登入體驗示範屋", ja: "ログインなしで試す" },
  landedTitle: { en: "Transparent Landed Cost", "zh-Hans": "到岸价透明核算", "zh-Hant": "到岸價透明核算", ja: "到着総額の透明試算" },
  landedCheck: { en: "Voltage & doorway dimensions verified", "zh-Hans": "电压与入户尺寸已核对", "zh-Hant": "電壓與入戶尺寸已核對", ja: "電圧・搬入寸法を確認済み" },
  pillar1: { en: "3D Layout & MEP X-Ray", "zh-Hans": "3D 实时摆放与水电透视", "zh-Hant": "3D 即時擺放與水電透視", ja: "3D 配置・設備透視" },
  pillar2: { en: "Foshan Factory Direct Quotes", "zh-Hans": "佛山源头工厂直连报价", "zh-Hant": "佛山源頭工廠直連報價", ja: "仏山工場の直接見積" },
  pillar3: { en: "6-Sheet CAD & Compliance", "zh-Hans": "6 联施工图与新港日美合规", "zh-Hant": "6 聯施工圖與新港日美合規", ja: "6面施工図・各国規格対応" },
  roleOwner: { en: "Homeowner", "zh-Hans": "业主登录", "zh-Hant": "業主登入", ja: "オーナー" },
  roleFactory: { en: "Foshan Factory", "zh-Hans": "佛山合作工厂", "zh-Hant": "佛山合作工廠", ja: "仏山提携工場" },
  ownerTitle: { en: "Sign in to your home studio", "zh-Hans": "登录你的房屋工作台", "zh-Hant": "登入你的房屋工作台", ja: "住まいスタジオにログイン" },
  registerTitle: { en: "Create your home studio account", "zh-Hans": "注册你的房屋工作台", "zh-Hant": "註冊你的房屋工作台", ja: "アカウントを作成" },
  ownerSub: { en: "Sync your floor plans, 3D layouts & factory quotes", "zh-Hans": "同步你的户型方案、3D 摆放与工厂回价单", "zh-Hant": "同步你的戶型方案、3D 擺放與工廠回價單", ja: "間取り・3D 配置・工場見積をまとめて同期" },
  tabPassword: { en: "Account & Password", "zh-Hans": "账号密码登录", "zh-Hant": "帳號密碼登入", ja: "ID・パスワード" },
  tabPhone: { en: "Phone Login", "zh-Hans": "手机号登录", "zh-Hant": "手機號登入", ja: "電話番号ログイン" },
  userPlaceholder: { en: "Username or account", "zh-Hans": "请输入账号 / 用户名", "zh-Hant": "請輸入帳號 / 使用者名稱", ja: "アカウント / ユーザー名" },
  passPlaceholder: { en: "Password", "zh-Hans": "请输入密码", "zh-Hant": "請輸入密碼", ja: "パスワード" },
  confirmPlaceholder: { en: "Confirm password", "zh-Hans": "请再次输入密码", "zh-Hant": "請再次輸入密碼", ja: "パスワード（確認）" },
  showPass: { en: "Show password", "zh-Hans": "显示密码", "zh-Hant": "顯示密碼", ja: "パスワードを表示" },
  hidePass: { en: "Hide password", "zh-Hans": "隐藏密码", "zh-Hant": "隱藏密碼", ja: "パスワードを隠す" },
  remember: { en: "Keep me signed in", "zh-Hans": "记住登录状态", "zh-Hant": "記住登入狀態", ja: "ログイン状態を保持" },
  forgot: { en: "Forgot password?", "zh-Hans": "忘记密码？", "zh-Hant": "忘記密碼？", ja: "パスワードを忘れた方" },
  forgotNotice: {
    en: "Demo environment default account: admin / 123456. Contact workspace admin to reset custom passwords.",
    "zh-Hans": "当前环境默认体验账号为 admin / 123456；自建账号重置请联系管理员。",
    "zh-Hant": "當前環境預設體驗帳號為 admin / 123456；自建帳號重設請聯絡管理員。",
    ja: "デモ環境の初期アカウントは admin / 123456 です。",
  },
  submitLogin: { en: "Sign in & open my homes →", "zh-Hans": "登录并进入我的房屋 →", "zh-Hant": "登入並進入我的房屋 →", ja: "ログインしてマイホームへ →" },
  submitRegister: { en: "Create account & enter →", "zh-Hans": "注册并进入我的房屋 →", "zh-Hant": "註冊並進入我的房屋 →", ja: "登録してはじめる →" },
  submitting: { en: "Signing in…", "zh-Hans": "正在登录…", "zh-Hant": "正在登入…", ja: "ログイン中…" },
  orQuick: { en: "Or continue with", "zh-Hans": "或使用以下方式快捷登录", "zh-Hant": "或使用以下方式快捷登入", ja: "または外部アカウントでログイン" },
  google: { en: "Continue with Google", "zh-Hans": "Google 继续", "zh-Hant": "Google 繼續", ja: "Google で続行" },
  zhihu: { en: "Sign in with Zhihu", "zh-Hans": "知乎登录", "zh-Hant": "知乎登入", ja: "知乎でログイン" },
  oauthNotice: {
    en: "Third-party OAuth requires configuring client keys in .env.local. Use account admin / 123456 to sign in right away.",
    "zh-Hans": "当前演示环境未配置第三方 OAuth 密钥，可直接点击下方默认账号 admin / 123456 登录体验。",
    "zh-Hant": "當前演示環境未設定第三方 OAuth 金鑰，可直接點選下方預設帳號 admin / 123456 登入體驗。",
    ja: "デモ環境では外部 OAuth 未設定のため、admin / 123456 でログインできます。",
  },
  phonePlaceholder: { en: "Mobile number (e.g. +86 138… / +65 9…)", "zh-Hans": "请输入手机号（支持中国大陆 / 新加坡 / 香港）", "zh-Hant": "請輸入手機號（支援中國大陸 / 新加坡 / 香港）", ja: "携帯電話番号を入力" },
  phoneNotice: {
    en: "SMS gateway is not enabled in this deployment. Switch to Account & Password (admin / 123456) to sign in immediately.",
    "zh-Hans": "当前部署未接入短信网关，请切换至「账号密码登录」（默认账号 admin / 123456）。",
    "zh-Hant": "當前部署未接入簡訊閘道，請切換至「帳號密碼登入」（預設帳號 admin / 123456）。",
    ja: "SMS 認証は未設定です。「ID・パスワード」（admin / 123456）をご利用ください。",
  },
  switchToPassword: { en: "Use Account & Password →", "zh-Hans": "切回账号密码登录 →", "zh-Hant": "切回帳號密碼登入 →", ja: "ID・パスワードへ戻る →" },
  noAccount: { en: "New here? ", "zh-Hans": "还没有账号？", "zh-Hant": "還沒有帳號？", ja: "アカウントをお持ちでないですか？" },
  registerNow: { en: "Create an account", "zh-Hans": "立即注册", "zh-Hant": "立即註冊", ja: "新規登録" },
  haveAccount: { en: "Already have an account? ", "zh-Hans": "已有账号？", "zh-Hant": "已有帳號？", ja: "すでにアカウントをお持ちですか？" },
  backToLogin: { en: "Sign in", "zh-Hans": "返回登录", "zh-Hant": "返回登入", ja: "ログインへ戻る" },
  orTryPrefix: { en: ", or ", "zh-Hans": "，也可以先 ", "zh-Hant": "，也可以先 ", ja: "、または " },
  tryDemoInline: { en: "explore the SG 4-Room demo home", "zh-Hans": "体验新加坡 4-Room 示范屋", "zh-Hant": "體驗新加坡 4-Room 示範屋", ja: "シンガポール 4-Room デモを体験" },
  privacyFooter: {
    en: "Privacy: Homeowner plans & factory RFQs are isolated via independent tokens",
    "zh-Hans": "隐私保护：业主方案与工厂询价单采用独立 Token 隔离",
    "zh-Hant": "隱私保護：業主方案與工廠詢價單採用獨立 Token 隔離",
    ja: "プライバシー保護：オーナー案と工場見積は独立トークンで隔離",
  },
  demoFill: { en: "Fill default account (admin / 123456)", "zh-Hans": "一键填入默认账号：admin / 123456", "zh-Hant": "一鍵填入預設帳號：admin / 123456", ja: "デモアカウントを入力 (admin / 123456)" },
  factoryTitle: { en: "Foshan Factory Desk", "zh-Hans": "进入佛山工厂工作台", "zh-Hant": "進入佛山工廠工作台", ja: "仏山工場ワークベンチ" },
  factorySub: {
    en: "Paste your platform-issued desk link or token to quote RFQs and group-buy tiers",
    "zh-Hans": "输入平台签发的专属工作台链接或 Token，直连处理询价单与拼单阶梯价",
    "zh-Hant": "輸入平台簽發的專屬工作台連結或 Token，直連處理詢價單與拼單階梯價",
    ja: "専用リンクまたはトークンを入力して見積・共同購入に対応",
  },
  factoryPlaceholder: { en: "Paste /f/<token> link or factory token", "zh-Hans": "粘贴 /f/<token> 链接或工厂 Token", "zh-Hant": "貼上 /f/<token> 連結或工廠 Token", ja: "/f/<token> またはトークンを貼り付け" },
  factoryEnter: { en: "Open Factory Desk →", "zh-Hans": "进入工厂工作台 →", "zh-Hant": "進入工廠工作台 →", ja: "工場画面を開く →" },
  factoryInvalid: { en: "Please enter a valid factory desk token or /f/<token> link.", "zh-Hans": "请输入有效的工厂工作台 Token 或 /f/<token> 链接。", "zh-Hant": "請輸入有效的工廠工作台 Token 或 /f/<token> 連結。", ja: "有効なトークンまたは /f/<token> を入力してください。" },
  factoryDemoLink: { en: "Browse demo factory desk links", "zh-Hans": "查看本地示例工厂入口", "zh-Hant": "查看本地範例工廠入口", ja: "デモ用工場リンク一覧" },
  alreadySignedIn: { en: "Signed in as", "zh-Hans": "当前已登录账号", "zh-Hant": "目前登入帳號", ja: "ログイン中" },
  continueToApp: { en: "Enter my homes →", "zh-Hans": "直接进入我的房屋 →", "zh-Hant": "直接進入我的房屋 →", ja: "マイホームへ進む →" },
  switchAccount: { en: "Sign out & switch", "zh-Hans": "退出并切换账号", "zh-Hant": "登出並切換帳號", ja: "ログアウトして切替" },
  mismatchPass: { en: "Passwords do not match.", "zh-Hans": "两次输入的密码不一致。", "zh-Hant": "兩次輸入的密碼不一致。", ja: "パスワードが一致しません。" },
  errGeneric: { en: "Sign-in failed. Please try again.", "zh-Hans": "登录失败，请检查账号或密码。", "zh-Hant": "登入失敗，請檢查帳號或密碼。", ja: "ログインに失敗しました。" },
} as const;

type CopyKey = keyof typeof COPY;

function GoogleIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.68-.22-2.47H12v4.68h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.83z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4-3.1z" />
      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.6 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1C6.23 6.86 8.88 4.75 12 4.75z" />
    </svg>
  );
}

function ZhihuIcon() {
  return (
    <span className="zhihu-icon" aria-hidden="true">知</span>
  );
}

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {open ? (
        <>
          <path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7z" />
          <circle cx="12" cy="12" r="3" />
        </>
      ) : (
        <>
          <path d="M17.94 17.94A10.9 10.9 0 0 1 12 19c-6.2 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A10.6 10.6 0 0 1 12 5c6.2 0 10 7 10 7a18.4 18.4 0 0 1-2.16 3.19" />
          <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
          <line x1="2" y1="2" x2="22" y2="22" />
        </>
      )}
    </svg>
  );
}

export default function LoginPage({ initialUser, nextPath }: { initialUser: AuthUser | null; nextPath: string }) {
  const [lang, setLang] = useLang();
  const c = (k: CopyKey) => COPY[k][lang as Lang];

  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [role, setRole] = useState<"owner" | "factory">("owner");
  const [method, setMethod] = useState<"password" | "phone">("password");
  const [mode, setMode] = useState<"login" | "register">("login");

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [remember, setRemember] = useState(true);
  const [phone, setPhone] = useState("");
  const [factoryInput, setFactoryInput] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function handleOwnerSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (mode === "register" && password !== confirmPass) {
      setError(c("mismatchPass"));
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
        setError(typeof data.error === "string" ? data.error : c("errGeneric"));
        return;
      }
      location.href = nextPath || "/";
    } catch {
      setError(c("errGeneric"));
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setUser(null);
    } finally {
      setBusy(false);
    }
  }

  function handleFactorySubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const raw = factoryInput.trim();
    const match = raw.match(/(?:\/f\/)?([A-Za-z0-9_-]{16,64})(?:[/?#].*)?$/);
    if (!match) {
      setError(c("factoryInvalid"));
      return;
    }
    location.href = `/f/${match[1]}`;
  }

  function fillDemoAccount() {
    setRole("owner");
    setMethod("password");
    setMode("login");
    setUsername("admin");
    setPassword("123456");
    setError("");
    setNotice("");
  }

  return (
    <div className="login-page">
      <header className="login-head">
        <div className="site-brand">
          <Brand label={c("brandName")} />
          <div>
            <b>{c("brandName")}</b>
            <span>{c("brandSub")}</span>
          </div>
        </div>
        <div className="login-head-end">
          <LangSwitch lang={lang} onChange={setLang} />
          <a className="btn-pill ghost small" href="/">{c("tryDemo")}</a>
        </div>
      </header>

      <main className="login-main">
        {/* Left: Photorealistic 3D Architectural Showcase + Transparent Cost Overlay */}
        <section className="login-visual" aria-label={c("brandName")}>
          <div className="login-showcase login-photo-showcase">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/showcase/hero-living.jpg"
              alt={c("brandName")}
              className="login-showcase-img"
            />
            <div className="login-showcase-scrim" aria-hidden="true" />

            <div className="login-showcase-top">
              <span className="login-showcase-badge">{c("showcaseTag")}</span>
              <h2>{c("showcaseHeadline")}</h2>
            </div>

            <div className="dark-card login-budget-float">
              <span className="on-dark-muted small">{c("landedTitle")}</span>
              <div className="big-money on-dark login-money">
                <small>SGD</small>
                <b>18,600</b>
              </div>
              <div className="seg-bar" aria-hidden="true">
                <i style={{ width: "44%", background: "#3B82F6" }} />
                <i style={{ width: "24%", background: "#10B981" }} />
                <i style={{ width: "18%", background: "#F59E0B" }} />
                <i style={{ width: "14%", background: "#94A3B8" }} />
              </div>
              <span className="login-budget-check">
                <span className="login-check-dot" aria-hidden="true">✓</span>
                {c("landedCheck")}
              </span>
            </div>
          </div>

          <div className="login-pillars">
            <span>{c("pillar1")}</span>
            <span>{c("pillar2")}</span>
            <span>{c("pillar3")}</span>
          </div>
        </section>

        {/* Right: Clean Pure-White Auth Card */}
        <section className="login-panel-col">
          <div className="soft-card login-card">
            <div className="login-role-switch" role="tablist" aria-label="Account role">
              <button
                type="button"
                role="tab"
                aria-selected={role === "owner"}
                onClick={() => { setRole("owner"); setError(""); setNotice(""); }}
              >
                {c("roleOwner")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={role === "factory"}
                onClick={() => { setRole("factory"); setError(""); setNotice(""); }}
              >
                {c("roleFactory")}
              </button>
            </div>

            {role === "owner" ? (
              user ? (
                <div className="login-signed-box">
                  <h1>{c("ownerTitle")}</h1>
                  <p className="muted small">
                    {c("alreadySignedIn")}：<b>{user.displayName}</b>（<code>{user.username}</code>）
                  </p>
                  <a className="btn-pill primary large login-submit" href={nextPath || "/"}>
                    {c("continueToApp")}
                  </a>
                  <button type="button" className="btn-pill ghost" disabled={busy} onClick={() => void handleLogout()}>
                    {c("switchAccount")}
                  </button>
                </div>
              ) : (
                <>
                  <div className="login-title-block">
                    <h1>{mode === "register" ? c("registerTitle") : c("ownerTitle")}</h1>
                    <p className="muted small">{c("ownerSub")}</p>
                  </div>

                  {mode === "login" && (
                    <div className="login-method-tabs" role="tablist">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={method === "password"}
                        onClick={() => { setMethod("password"); setError(""); setNotice(""); }}
                      >
                        {c("tabPassword")}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={method === "phone"}
                        onClick={() => { setMethod("phone"); setError(""); setNotice(""); }}
                      >
                        {c("tabPhone")}
                      </button>
                    </div>
                  )}

                  {method === "password" || mode === "register" ? (
                    <form className="login-form" onSubmit={(e) => void handleOwnerSubmit(e)}>
                      <div className="login-input-wrap">
                        <input
                          name="username"
                          type="text"
                          autoComplete="username"
                          required
                          maxLength={32}
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder={c("userPlaceholder")}
                          aria-label={c("userPlaceholder")}
                        />
                      </div>

                      <div className="login-input-wrap has-toggle">
                        <input
                          name="password"
                          type={showPass ? "text" : "password"}
                          autoComplete={mode === "register" ? "new-password" : "current-password"}
                          required
                          maxLength={128}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={c("passPlaceholder")}
                          aria-label={c("passPlaceholder")}
                        />
                        <button
                          type="button"
                          className="login-eye-btn"
                          onClick={() => setShowPass((v) => !v)}
                          aria-label={showPass ? c("hidePass") : c("showPass")}
                        >
                          <EyeIcon open={showPass} />
                        </button>
                      </div>

                      {mode === "register" && (
                        <div className="login-input-wrap">
                          <input
                            name="confirmPassword"
                            type={showPass ? "text" : "password"}
                            autoComplete="new-password"
                            required
                            maxLength={128}
                            value={confirmPass}
                            onChange={(e) => setConfirmPass(e.target.value)}
                            placeholder={c("confirmPlaceholder")}
                            aria-label={c("confirmPlaceholder")}
                          />
                        </div>
                      )}

                      <div className="login-util-row">
                        <label className="login-remember">
                          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                          <span>{c("remember")}</span>
                        </label>
                        {mode === "login" && (
                          <button
                            type="button"
                            className="login-text-btn"
                            onClick={() => { setError(""); setNotice(c("forgotNotice")); }}
                          >
                            {c("forgot")}
                          </button>
                        )}
                      </div>

                      {error && <p className="login-alert error" role="alert">{error}</p>}
                      {notice && <p className="login-alert info" role="status">{notice}</p>}

                      <button type="submit" className="btn-pill primary large login-submit" disabled={busy}>
                        {busy ? c("submitting") : mode === "register" ? c("submitRegister") : c("submitLogin")}
                      </button>

                      {mode === "login" && (
                        <button type="button" className="login-demo-fill" onClick={fillDemoAccount}>
                          {c("demoFill")}
                        </button>
                      )}
                    </form>
                  ) : (
                    <div className="login-form">
                      <div className="login-input-wrap">
                        <input
                          name="phone"
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder={c("phonePlaceholder")}
                          aria-label={c("phonePlaceholder")}
                        />
                      </div>
                      <p className="login-alert info" role="status">{c("phoneNotice")}</p>
                      <button
                        type="button"
                        className="btn-pill primary large login-submit"
                        onClick={() => { setMethod("password"); setNotice(""); }}
                      >
                        {c("switchToPassword")}
                      </button>
                    </div>
                  )}

                  <div className="login-divider">
                    <span>{c("orQuick")}</span>
                  </div>

                  <div className="login-oauth-row">
                    <button
                      type="button"
                      className="btn-pill ghost login-oauth-btn"
                      onClick={() => { setError(""); setNotice(c("oauthNotice")); }}
                    >
                      <GoogleIcon />
                      <span>{c("google")}</span>
                    </button>
                    <button
                      type="button"
                      className="btn-pill ghost login-oauth-btn"
                      onClick={() => { setError(""); setNotice(c("oauthNotice")); }}
                    >
                      <ZhihuIcon />
                      <span>{c("zhihu")}</span>
                    </button>
                  </div>

                  <div className="login-helper">
                    {mode === "login" ? (
                      <>
                        {c("noAccount")}
                        <button
                          type="button"
                          className="login-inline-link"
                          onClick={() => { setMode("register"); setMethod("password"); setError(""); setNotice(""); }}
                        >
                          {c("registerNow")}
                        </button>
                      </>
                    ) : (
                      <>
                        {c("haveAccount")}
                        <button
                          type="button"
                          className="login-inline-link"
                          onClick={() => { setMode("login"); setError(""); setNotice(""); }}
                        >
                          {c("backToLogin")}
                        </button>
                      </>
                    )}
                    {c("orTryPrefix")}
                    <a className="login-inline-link" href="/">{c("tryDemoInline")}</a>
                  </div>
                </>
              )
            ) : (
              <div className="login-factory-block">
                <div className="login-title-block">
                  <h1>{c("factoryTitle")}</h1>
                  <p className="muted small">{c("factorySub")}</p>
                </div>
                <form className="login-form" onSubmit={handleFactorySubmit}>
                  <div className="login-input-wrap">
                    <input
                      name="factoryToken"
                      type="text"
                      value={factoryInput}
                      onChange={(e) => setFactoryInput(e.target.value)}
                      placeholder={c("factoryPlaceholder")}
                      aria-label={c("factoryPlaceholder")}
                    />
                  </div>
                  {error && <p className="login-alert error" role="alert">{error}</p>}
                  <button type="submit" className="btn-pill primary large login-submit">
                    {c("factoryEnter")}
                  </button>
                </form>
                <div className="login-helper">
                  <a className="login-inline-link" href="/dev/factories">{c("factoryDemoLink")}</a>
                </div>
              </div>
            )}
          </div>
          <p className="login-privacy muted tiny">{c("privacyFooter")}</p>
        </section>
      </main>
    </div>
  );
}
