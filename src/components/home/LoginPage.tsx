"use client";

// 登录页（暖木画廊 · 双栏展示版）：左侧 3D 样板间 + 到岸价透明核算浮层 + 刘看山，右侧业主账号密码 / 佛山合作工厂双边入口。
import { useState, type FormEvent } from "react";
import type { AuthUser } from "@/lib/auth";
import type { Lang } from "@/lib/home/types";
import { Kanshan } from "./Kanshan";
import { Brand, LangSwitch, useLang } from "./ui";

const COPY = {
  brandName: { en: "Kanshan Home", "zh-Hans": "看山家装", "zh-Hant": "看山家裝", ja: "看山ホーム" },
  brandSub: {
    en: "Kanshan Home · Greater Bay Area Factory Direct & AI Interior Studio",
    "zh-Hans": "Kanshan Home · 大湾区家具直采与 AI 家装工作台",
    "zh-Hant": "Kanshan Home · 大灣區傢俱直採與 AI 家裝工作台",
    ja: "Kanshan Home · 大湾区工場直結 AI インテリアスタジオ",
  },
  tryDemo: { en: "Try demo home", "zh-Hans": "免登录体验示范屋", "zh-Hant": "免登入體驗示範屋", ja: "ログインなしで試す" },
  landedTitle: { en: "Transparent Landed Cost", "zh-Hans": "到岸价透明核算", "zh-Hant": "到岸價透明核算", ja: "到着総額の透明試算" },
  landedCheck: { en: "Voltage & doorway dimensions verified", "zh-Hans": "电压与入户尺寸已核对", "zh-Hant": "電壓與入戶尺寸已核對", ja: "電圧・搬入寸法を確認済み" },
  bubble: { en: "Welcome back — let's keep shaping your new home", "zh-Hans": "欢迎回来，继续打磨你的新家", "zh-Hant": "歡迎回來，繼續打磨你的新家", ja: "おかえりなさい。新しい住まいを仕上げましょう" },
  pillar1: { en: "3D Layout & MEP X-Ray", "zh-Hans": "3D 实时摆放与水电透视", "zh-Hant": "3D 即時擺放與水電透視", ja: "3D 配置・設備透視" },
  pillar2: { en: "Foshan Factory Direct Quotes", "zh-Hans": "佛山源头工厂直连报价", "zh-Hant": "佛山源頭工廠直連報價", ja: "仏山工場の直接見積" },
  pillar3: { en: "SG / HK / JP / US Compliance & Pooling", "zh-Hans": "新港日美合规与拼柜省运", "zh-Hant": "新港日美合規與拼櫃省運", ja: "各国規格・混載配送" },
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

/** 暖木等轴 3D 客卧建筑示意图：纯矢量 SVG，Retina 高清零外部依赖，还原暖象牙/鼠尾草绿/暖橡木材质与尺寸标注 */
function IsometricHomeSvg() {
  return (
    <svg className="login-iso-svg" viewBox="0 0 640 430" fill="none" role="img" aria-label="Kanshan Home 3D isometric warm-wood apartment preview">
      <defs>
        <linearGradient id="floorWood" x1="120" y1="220" x2="520" y2="390" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#efe0c8" />
          <stop offset="55%" stopColor="#e4cfb0" />
          <stop offset="100%" stopColor="#d8be98" />
        </linearGradient>
        <linearGradient id="wallSage" x1="180" y1="80" x2="340" y2="260" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e3ecdf" />
          <stop offset="100%" stopColor="#cedbc8" />
        </linearGradient>
        <linearGradient id="wallSand" x1="340" y1="80" x2="510" y2="250" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f5e9d5" />
          <stop offset="100%" stopColor="#e9d8bc" />
        </linearGradient>
        <linearGradient id="wallLeft" x1="90" y1="140" x2="210" y2="290" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f7f0e5" />
          <stop offset="100%" stopColor="#ebe1d1" />
        </linearGradient>
        <linearGradient id="sunGlow" x1="120" y1="160" x2="360" y2="340" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fffdf6" stopOpacity="0.62" />
          <stop offset="100%" stopColor="#fffdf6" stopOpacity="0" />
        </linearGradient>
        <filter id="softDrop" x="-10%" y="-10%" width="120%" height="130%">
          <feDropShadow dx="0" dy="10" stdDeviation="12" floodColor="#241c16" floodOpacity="0.09" />
        </filter>
      </defs>

      {/* 建筑尺寸标注线 */}
      <g stroke="#9b8f81" strokeWidth="1" fill="#7c7063" fontSize="11" fontFamily="var(--num)">
        {/* 左上 5800 */}
        <line x1="92" y1="142" x2="225" y2="66" />
        <line x1="88" y1="136" x2="96" y2="148" />
        <line x1="221" y1="60" x2="229" y2="72" />
        <text x="148" y="96" transform="rotate(-30 148 96)" textAnchor="middle">5800</text>
        {/* 中左 3300 */}
        <line x1="236" y1="66" x2="316" y2="112" />
        <text x="281" y="84" transform="rotate(30 281 84)" textAnchor="middle">3300</text>
        {/* 中右 2300 */}
        <line x1="326" y1="112" x2="386" y2="78" />
        <text x="354" y="88" transform="rotate(-30 354 88)" textAnchor="middle">2300</text>
        {/* 右上 4000 */}
        <line x1="396" y1="78" x2="532" y2="156" />
        <line x1="392" y1="84" x2="400" y2="72" />
        <line x1="528" y1="162" x2="536" y2="150" />
        <text x="472" y="109" transform="rotate(30 472 109)" textAnchor="middle">4000</text>
        {/* 左侧高 2900 */}
        <line x1="76" y1="165" x2="76" y2="275" />
        <line x1="70" y1="165" x2="82" y2="165" />
        <line x1="70" y1="275" x2="82" y2="275" />
        <text x="66" y="222" transform="rotate(-90 66 222)" textAnchor="middle">2900</text>
        {/* 右侧高 1800 */}
        <line x1="548" y1="172" x2="548" y2="278" />
        <text x="560" y="226" transform="rotate(-90 560 226)" textAnchor="middle">1800</text>
        {/* 底边 3000 */}
        <line x1="312" y1="404" x2="528" y2="280" />
        <text x="430" y="352" transform="rotate(-30 430 352)" textAnchor="middle">3000</text>
      </g>

      {/* 整体等轴户型主体 */}
      <g filter="url(#softDrop)">
        {/* 地面木地板 */}
        <polygon points="94,274 228,196 318,248 392,205 524,281 312,404" fill="url(#floorWood)" stroke="#c7b295" strokeWidth="1.2" />
        {/* 地板木纹细线 */}
        <g stroke="#cfa97b" strokeOpacity="0.34" strokeWidth="1">
          <line x1="128" y1="294" x2="352" y2="164" />
          <line x1="164" y1="315" x2="394" y2="182" />
          <line x1="200" y1="336" x2="430" y2="203" />
          <line x1="236" y1="357" x2="466" y2="224" />
          <line x1="272" y1="378" x2="500" y2="246" />
        </g>

        {/* 左外墙（落地窗） */}
        <polygon points="94,162 228,84 228,196 94,274" fill="url(#wallLeft)" stroke="#d2c4b0" strokeWidth="1.2" />
        {/* 落地窗框与日光 */}
        <polygon points="114,168 206,115 206,204 114,257" fill="#fbf7ee" stroke="#c8b9a3" strokeWidth="1.4" />
        <line x1="160" y1="141" x2="160" y2="230" stroke="#c8b9a3" strokeWidth="1.2" />
        <polygon points="114,257 206,204 338,280 246,333" fill="url(#sunGlow)" />

        {/* 中左鼠尾草绿墙（客厅背景墙） */}
        <polygon points="228,84 318,136 318,248 228,196" fill="url(#wallSage)" stroke="#becbb8" strokeWidth="1.2" />
        {/* 客厅极简装饰挂画 */}
        <polygon points="256,144 294,166 294,194 256,172" fill="#f7f3eb" stroke="#c8bda9" strokeWidth="1" />

        {/* 中间隔断墙 */}
        <polygon points="318,136 392,93 392,205 318,248" fill="#dbe5d5" stroke="#bccab5" strokeWidth="1.2" />

        {/* 右侧暖沙色卧室墙 */}
        <polygon points="392,93 524,169 524,281 392,205" fill="url(#wallSand)" stroke="#d6c2a5" strokeWidth="1.2" />
        {/* 卧室小窗 */}
        <polygon points="468,162 504,183 504,228 468,207" fill="#fcf9f1" stroke="#cbb89d" strokeWidth="1.3" />
        <line x1="486" y1="172" x2="486" y2="217" stroke="#cbb89d" strokeWidth="1" />

        {/* 墙顶厚度切面 */}
        <polygon points="88,159 228,78 318,130 392,87 530,166 524,169 392,93 318,136 228,84 94,162" fill="#e5dac9" stroke="#cbbca7" strokeWidth="0.9" />
      </g>

      {/* 客厅地毯 */}
      <polygon points="154,296 254,238 352,295 252,353" fill="#e6e2d6" stroke="#d4cec0" strokeWidth="1" />

      {/* 客厅亚麻三人沙发 */}
      <g>
        {/* 沙发底座 */}
        <polygon points="136,274 222,224 252,241 166,291" fill="#e8dcc8" stroke="#cbb99e" strokeWidth="1" />
        <polygon points="136,274 166,291 166,304 136,287" fill="#d7c6ab" />
        <polygon points="166,291 252,241 252,254 166,304" fill="#ccb99b" />
        {/* 沙发靠背 */}
        <polygon points="136,252 222,202 234,209 148,259" fill="#efe5d5" stroke="#cbb99e" strokeWidth="1" />
        <polygon points="148,259 234,209 234,232 148,282" fill="#e2d3bc" />
        {/* 抱枕 */}
        <polygon points="162,255 180,245 184,262 166,272" fill="#d7e1d1" stroke="#b9c7b2" strokeWidth="0.8" />
        <polygon points="200,234 218,224 222,240 204,250" fill="#dcc7a6" stroke="#c3aa85" strokeWidth="0.8" />
      </g>

      {/* 洞石茶几 */}
      <g>
        <polygon points="212,286 254,262 290,283 248,307" fill="#f3ede2" stroke="#cfc3b1" strokeWidth="1" />
        <polygon points="212,286 248,307 248,315 212,294" fill="#ddd2c1" />
        <polygon points="248,307 290,283 290,291 248,315" fill="#d0c3af" />
      </g>

      {/* 电视柜与超薄电视 */}
      <g>
        <polygon points="278,342 352,299 374,312 300,355" fill="#f4eee4" stroke="#cfc3b0" strokeWidth="1" />
        <polygon points="278,342 300,355 300,368 278,355" fill="#dfd4c2" />
        <polygon points="300,355 374,312 374,325 300,368" fill="#d1c4b0" />
        {/* 电视屏幕 */}
        <polygon points="304,314 354,285 354,316 304,345" fill="#faf7f0" stroke="#cbc0ae" strokeWidth="1.2" />
      </g>

      {/* 橄榄绿龟背竹盆栽 */}
      <g>
        <ellipse cx="132" cy="256" rx="11" ry="6" fill="#c9b499" />
        <path d="M121,256 L124,273 C128,276 136,276 140,273 L143,256 Z" fill="#b79f83" />
        <circle cx="126" cy="240" r="10" fill="#4f6d52" />
        <circle cx="138" cy="238" r="11" fill="#3d5a40" />
        <circle cx="132" cy="227" r="9" fill="#5e7f61" />
        <circle cx="121" cy="232" r="7" fill="#6b8c6e" />
      </g>

      {/* 卧室暖木双人床 */}
      <g>
        {/* 床头板 */}
        <polygon points="348,200 412,163 422,169 358,206" fill="#d7c2a3" stroke="#bda583" strokeWidth="1" />
        <polygon points="358,206 422,169 422,196 358,233" fill="#cbb391" />
        {/* 床垫与被褥 */}
        <polygon points="360,224 422,188 486,225 424,261" fill="#f6f0e5" stroke="#d5c6af" strokeWidth="1" />
        <polygon points="384,238 446,202 486,225 424,261" fill="#e5d3b5" stroke="#ccb592" strokeWidth="0.9" />
        <polygon points="360,224 424,261 424,275 360,238" fill="#d4bf9e" />
        <polygon points="424,261 486,225 486,239 424,275" fill="#c7b08c" />
        {/* 枕头 */}
        <polygon points="370,214 392,201 404,208 382,221" fill="#fffdf8" stroke="#d9cebd" strokeWidth="0.8" />
        <polygon points="396,199 418,186 430,193 408,206" fill="#fffdf8" stroke="#d9cebd" strokeWidth="0.8" />
      </g>
    </svg>
  );
}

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
            <b className="serif">{c("brandName")}</b>
            <span>{c("brandSub")}</span>
          </div>
        </div>
        <div className="login-head-end">
          <LangSwitch lang={lang} onChange={setLang} />
          <a className="btn-pill ghost small" href="/">{c("tryDemo")}</a>
        </div>
      </header>

      <main className="login-main">
        {/* 左侧：暖木 3D 样板间 + 到岸价透明核算浮层 + 刘看山 + 三大价值胶囊 */}
        <section className="login-visual" aria-label={c("brandName")}>
          <div className="soft-card login-showcase">
            <IsometricHomeSvg />

            <div className="dark-card login-budget-float">
              <span className="on-dark-muted small">{c("landedTitle")}</span>
              <div className="big-money on-dark login-money">
                <small>SGD</small>
                <b>18,600</b>
              </div>
              <div className="seg-bar" aria-hidden="true">
                <i style={{ width: "44%", background: "#a9c49f" }} />
                <i style={{ width: "24%", background: "#d9b878" }} />
                <i style={{ width: "18%", background: "#e7cfa6" }} />
                <i style={{ width: "14%", background: "#f5f1ea" }} />
              </div>
              <span className="login-budget-check">
                <span className="login-check-dot" aria-hidden="true">✓</span>
                {c("landedCheck")}
              </span>
            </div>

            <div className="login-mascot-wrap">
              <div className="login-bubble">{c("bubble")}</div>
              <Kanshan mood="wave" size={96} className="login-mascot" alt={c("brandName")} />
            </div>
          </div>

          <div className="login-pillars">
            <span>{c("pillar1")}</span>
            <span>{c("pillar2")}</span>
            <span>{c("pillar3")}</span>
          </div>
        </section>

        {/* 右侧：双角色登录卡片 */}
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
                  <h1 className="serif">{c("ownerTitle")}</h1>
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
                    <h1 className="serif">{mode === "register" ? c("registerTitle") : c("ownerTitle")}</h1>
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
                  <h1 className="serif">{c("factoryTitle")}</h1>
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
