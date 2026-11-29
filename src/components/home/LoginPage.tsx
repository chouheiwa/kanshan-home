"use client";

// Modern Kujiale / Coohom Pure-White Tech Login Page (2-Column Architectural Showcase + Minimal White Card)
// Supports Homeowner Login/Register + Zhihu OAuth probe + Foshan B2B Factory Login/Registration + 1-click Judge Quick-Fill
import { useEffect, useState, type FormEvent } from "react";
import type { AuthUser } from "@/lib/auth";
import type { FactoryRole } from "@/lib/factoryAuth";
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
  zhihuUnconfiguredNotice: {
    en: "Zhihu OAuth adapter is installed and ready (set ZHIHU_OAUTH_APP_ID / SECRET / REDIRECT_URI in .env.local to enable). Meanwhile, use the 1-click judge demo account admin / 123456 below.",
    "zh-Hans": "知乎 OAuth 2.0 适配层已就绪（当前未配置 ZHIHU_OAUTH_* 环境变量）。评委可直接点击下方一键填入 admin / 123456，或切至「佛山合作工厂」体验三角色演示账号。",
    "zh-Hant": "知乎 OAuth 2.0 適配層已就緒（目前未設定 ZHIHU_OAUTH_* 環境變數）。評委可直接點擊下方一鍵填入 admin / 123456 登入體驗。",
    ja: "知乎 OAuth 2.0 アダプタは導入済みです（環境変数 ZHIHU_OAUTH_* 未設定）。下の admin / 123456 ワンクリック入力ですぐにログインできます。",
  },
  zhihuErrorNotice: {
    en: "Zhihu OAuth sign-in did not complete (your Zhihu account may not have phone/real-name verification completed, or the upstream authorization expired). Use the 1-click Isolated Judge Session below to start immediately.",
    "zh-Hans": "知乎授权登录未能完成（可能是当前知乎账号尚未实名/未绑定手机号，或授权状态已过期）。建议直接点击下方「评委一键生成独立体验账号（数据完全隔离）」秒进体验。",
    "zh-Hant": "知乎授權登入未能完成（可能是目前知乎帳號尚未實名/未綁定手機號，或授權狀態已過期）。建議直接點擊下方「評委一鍵生成獨立體驗帳號（資料完全隔離）」立即體驗。",
    ja: "知乎 OAuth ログインが完了しませんでした（実名・携帯番号未連携または認証期限切れの可能性があります）。下の「審査員ワンクリック独立体験アカウント」をご利用ください。",
  },
  zhihuUnverifiedNotice: {
    en: "Zhihu authorization could not verify real-name / phone binding on this account. Click the 1-click Isolated Judge Session button below to get a private cloned SG Tengah HDB studio immediately.",
    "zh-Hans": "知乎授权未通过：当前知乎账号可能尚未完成实名或手机号绑定。请直接点击下方「评委一键生成独立体验账号（数据完全隔离）」，无需绑定即可立即体验全流程。",
    "zh-Hant": "知乎授權未通過：目前知乎帳號可能尚未完成實名或手機號綁定。請直接點擊下方「評委一鍵生成獨立體驗帳號（資料完全隔離）」立即體驗。",
    ja: "この知乎アカウントは実名・電話番号未認証のためログインできませんでした。下の「審査員ワンクリック独立体験アカウント」からすぐにお試しいただけます。",
  },
  zhihuStateNotice: {
    en: "Zhihu sign-in session expired or state check failed. Please retry Zhihu sign-in or use the 1-click Isolated Judge Session below.",
    "zh-Hans": "知乎登录状态校验已过期或失效，请重试知乎登录，或直接点击下方「评委一键生成独立体验账号（数据完全隔离）」进入工作台。",
    "zh-Hant": "知乎登入狀態校驗已過期或失效，請重試知乎登入，或直接點擊下方「評委一鍵生成獨立體驗帳號（資料完全隔離）」進入工作台。",
    ja: "知乎ログインの検証期限が切れました。再度お試しいただくか、下のワンクリック独立体験アカウントをご利用ください。",
  },
  zhihuDeniedNotice: {
    en: "Zhihu authorization was cancelled. You can retry anytime or use the 1-click Isolated Judge Session below.",
    "zh-Hans": "你已取消知乎授权登录。可随时重试，或直接点击下方「评委一键生成独立体验账号（数据完全隔离）」进入工作台。",
    "zh-Hant": "你已取消知乎授權登入。可隨時重試，或直接點擊下方「評委一鍵生成獨立體驗帳號（資料完全隔離）」進入工作台。",
    ja: "知乎ログインがキャンセルされました。再試行するか、下のワンクリック独立体験アカウントをご利用ください。",
  },
  judgeSessionBtn: {
    en: "1-Click Isolated Judge Session (Private Workspace)",
    "zh-Hans": "评委一键生成独立体验账号（数据完全隔离）",
    "zh-Hant": "評委一鍵生成獨立體驗帳號（資料完全隔離）",
    ja: "審査員ワンクリック独立体験アカウント（完全分離）",
  },
  judgeSessionBusy: {
    en: "Creating isolated judge workspace…",
    "zh-Hans": "正在生成评委独立体验空间…",
    "zh-Hant": "正在生成評委獨立體驗空間…",
    ja: "独立体験ワークスペースを作成中…",
  },
  judgeSessionHint: {
    en: "Each click creates a private judge_* account + cloned SG Tengah HDB 4-Room home + dedicated Foshan factory order — zero collision between concurrent judges.",
    "zh-Hans": "每次点击自动创建独立账号 + 专属登加四房示范屋副本 + 独立佛山工厂排产单，多位评委并发零冲突",
    "zh-Hant": "每次點擊自動建立獨立帳號 + 專屬登加四房示範屋副本 + 獨立佛山工廠排產單，多位評委並發零衝突",
    ja: "クリックごとに専用アカウント・登加 HDB デモ複製・専用仏山工場オーダーを自動発行し、複数審査員の同時利用でも競合しません。",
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
    en: "Privacy: Cross-border B2B tenant isolation — homeowner PII is strictly redacted from factory portals",
    "zh-Hans": "隐私保护：跨境 B2B 实名认证与租户隔离，工厂端严禁接触业主姓名、电话与地址",
    "zh-Hant": "隱私保護：跨境 B2B 實名認證與租戶隔離，工廠端嚴禁接觸業主姓名、電話與地址",
    ja: "プライバシー保護：B2B テナント分離により工場側へ個人情報は非公開",
  },
  demoFill: { en: "Quick-fill Owner (admin / 123456)", "zh-Hans": "一键填入业主演示账号：admin / 123456", "zh-Hant": "一鍵填入業主示範帳號：admin / 123456", ja: "デモアカウント入力 (admin / 123456)" },
  factoryTitle: { en: "Foshan Factory Portal", "zh-Hans": "佛山合作工厂工作台", "zh-Hant": "佛山合作工廠工作台", ja: "仏山提携工場ポータル" },
  factoryRegTitle: { en: "Register your Foshan Factory", "zh-Hans": "合作工厂入驻注册", "zh-Hant": "合作工廠入駐註冊", ja: "提携工場を新規登録" },
  factorySub: {
    en: "Role-based B2B portal for RFQ quoting, group-buy tiers, CNC cutlists & 6-stage fulfillment",
    "zh-Hans": "支持厂长 / 报价员 / 生产拆单员三角色协同，一站处理询价、拼单阶梯价与 6 阶段排产",
    "zh-Hant": "支援廠長 / 報價員 / 生產拆單員三角色協同，一站處理詢價、拼單階梯價與排產",
    ja: "3ロール権限管理・見積・共同購入・6段階生産管理に対応",
  },
  factoryTabLogin: { en: "Factory Sign In", "zh-Hans": "工厂账号登录", "zh-Hant": "工廠帳號登入", ja: "工場ログイン" },
  factoryTabReg: { en: "Factory Registration", "zh-Hans": "新厂入驻注册", "zh-Hant": "新廠入駐註冊", ja: "工場を新規登録" },
  factoryEnter: { en: "Sign in to Factory Portal →", "zh-Hans": "登录并进入工厂工作台 →", "zh-Hant": "登入並進入工廠工作台 →", ja: "工場ポータルへログイン →" },
  factoryRegSubmit: { en: "Create Factory & Enter →", "zh-Hans": "完成工厂注册并进入 →", "zh-Hant": "完成工廠註冊並進入 →", ja: "工場を登録して開始 →" },
  factoryQuickLabel: { en: "Judge 1-Click Quick-Fill (Password: Foshan2026!)", "zh-Hans": "评委一键填入演示角色（密码统一 Foshan2026!）", "zh-Hant": "評委一鍵填入示範角色（密碼統一 Foshan2026!）", ja: "デモ工場ロール入力 (Foshan2026!)" },
  factoryNamePh: { en: "Factory name (e.g. Foshan Nanhai Woodcraft)", "zh-Hans": "工厂名称（如：佛山南海·臻木定制厂）", "zh-Hant": "工廠名稱（如：佛山南海·臻木定製廠）", ja: "工場名を入力" },
  factoryCityPh: { en: "City (e.g. Foshan Shunde)", "zh-Hans": "产业带城市（如：佛山顺德）", "zh-Hant": "產業帶城市（如：佛山順德）", ja: "所在地（例：仏山順徳）" },
  factoryAdminNamePh: { en: "Factory owner display name", "zh-Hans": "厂长 / 负责人姓名（如：陈厂长）", "zh-Hant": "廠長 / 負責人姓名", ja: "責任者氏名" },
  factoryAdminUserPh: { en: "Admin login username (3–32 chars)", "zh-Hans": "管理员登录账号（3–32 位）", "zh-Hant": "管理員登入帳號（3–32 位）", ja: "管理者ログインID" },
  alreadySignedIn: { en: "Signed in as", "zh-Hans": "当前已登录账号", "zh-Hant": "目前登入帳號", ja: "ログイン中" },
  continueToApp: { en: "Enter my homes →", "zh-Hans": "直接进入我的房屋 →", "zh-Hant": "直接進入我的房屋 →", ja: "マイホームへ進む →" },
  continueToFactory: { en: "Open Factory Portal →", "zh-Hans": "直接进入工厂工作台 →", "zh-Hant": "直接進入工廠工作台 →", ja: "工場ポータルを開く →" },
  switchAccount: { en: "Sign out & switch", "zh-Hans": "退出并切换账号", "zh-Hant": "登出並切換帳號", ja: "ログアウトして切替" },
  mismatchPass: { en: "Passwords do not match.", "zh-Hans": "两次输入的密码不一致。", "zh-Hant": "兩次輸入的密碼不一致。", ja: "パスワードが一致しません。" },
  errGeneric: { en: "Sign-in failed. Please try again.", "zh-Hans": "登录失败，请检查账号或密码。", "zh-Hant": "登入失敗，請檢查帳號或密碼。", ja: "ログインに失敗しました。" },
  notFactoryMember: {
    en: "This account is not linked to an active Foshan factory. Please sign in with a factory account or register your factory.",
    "zh-Hans": "该账号未绑定合作工厂，请使用工厂账号登录或切换至「新厂入驻注册」。",
    "zh-Hant": "該帳號未綁定合作工廠，請使用工廠帳號登入或切換至「新廠入駐註冊」。",
    ja: "このアカウントは工場に紐付いていません。工場アカウントでログインしてください。",
  },
  privatePlanNotice: {
    en: "Please sign in to view your private home plan. You will be redirected right back after signing in.",
    "zh-Hans": "请登录以查看你的私有方案，登录后将自动返回原页面。",
    "zh-Hant": "請登入以查看你的私有方案，登入後將自動返回原頁面。",
    ja: "非公開プランを表示するにはログインしてください。ログイン後、元のページへ自動的に戻ります。",
  },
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
  return <span className="zhihu-icon" aria-hidden="true">知</span>;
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

const FACTORY_QUICK_ROLES: ReadonlyArray<{ id: string; username: string; label: Record<Lang, string> }> = [
  {
    id: "owner",
    username: "foshan_boss",
    label: { en: "Factory Owner", "zh-Hans": "厂长/管理员", "zh-Hant": "廠長/管理員", ja: "工場長/管理者" },
  },
  {
    id: "estimator",
    username: "foshan_quote",
    label: { en: "Estimator", "zh-Hans": "报价员", "zh-Hant": "報價員", ja: "見積担当" },
  },
  {
    id: "production",
    username: "foshan_prod",
    label: { en: "Production / CNC", "zh-Hans": "生产拆单员", "zh-Hant": "生產拆單員", ja: "生産・CNC担当" },
  },
];

export default function LoginPage({
  initialUser,
  initialFactory,
  initialTab = "owner",
  nextPath,
  initialZhihuOAuth,
  initialErrorParam,
  initialReason,
}: {
  initialUser: AuthUser | null;
  initialFactory?: { id: string; name: string; role: FactoryRole } | null;
  initialTab?: "owner" | "factory";
  nextPath: string;
  initialZhihuOAuth?: string;
  initialErrorParam?: string;
  initialReason?: string;
}) {
  const [lang, setLang] = useLang();
  const c = (k: CopyKey) => COPY[k][lang as Lang];

  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [factoryInfo, setFactoryInfo] = useState(initialFactory ?? null);
  const [role, setRole] = useState<"owner" | "factory">(initialTab);
  const [method, setMethod] = useState<"password" | "phone">("password");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [factoryMode, setFactoryMode] = useState<"login" | "register">("login");

  // Owner auth form
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [remember, setRemember] = useState(true);
  const [phone, setPhone] = useState("");

  // Factory auth form
  const [facUsername, setFacUsername] = useState("");
  const [facPassword, setFacPassword] = useState("");
  const [facConfirmPass, setFacConfirmPass] = useState("");
  const [facName, setFacName] = useState("");
  const [facCity, setFacCity] = useState("佛山顺德");
  const [facDisplayName, setFacDisplayName] = useState("");

  // Optional Zhihu OAuth status (probed live from /api/auth/zhihu/status)
  const [zhihuOAuthReady, setZhihuOAuthReady] = useState(false);
  const [zhihuStatusChecked, setZhihuStatusChecked] = useState(false);
  const [zhihuParamNotice, setZhihuParamNotice] = useState<"unconfigured" | "error" | null>(() => {
    if (initialZhihuOAuth === "unconfigured") return "unconfigured";
    if (initialZhihuOAuth || initialErrorParam) return "error";
    return null;
  });
  const [zhihuReason, setZhihuReason] = useState<string>("");

  const [busy, setBusy] = useState(false);
  const [judgeBusy, setJudgeBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const r = sp.get("reason") ?? "";
      if (r) setZhihuReason(r);
      const zo = sp.get("zhihu_oauth");
      if (zo === "unconfigured") setZhihuParamNotice("unconfigured");
      else if (zo === "error") setZhihuParamNotice("error");
    } catch {
      // ignore URL parsing errors
    }
  }, []);

  useEffect(() => {
    let live = true;
    fetch("/api/auth/zhihu/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { configured?: boolean; enabled?: boolean } | null) => {
        if (!live) return;
        setZhihuStatusChecked(true);
        if (j && (j.configured === true || j.enabled === true)) {
          setZhihuOAuthReady(true);
        }
      })
      .catch(() => {
        if (live) setZhihuStatusChecked(true);
      });
    return () => {
      live = false;
    };
  }, []);

  async function handleOwnerSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setZhihuParamNotice(null);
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

  async function handleFactoryLogin(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: facUsername,
          password: facPassword,
          remember,
          requireFactory: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : c("errGeneric"));
        return;
      }
      if (!data.factory) {
        // 防御性清理：若意外签发了非工厂会话则立即登出清理 Cookie
        await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
        setError(c("notFactoryMember"));
        return;
      }
      location.href = nextPath && nextPath !== "/" ? nextPath : "/factory";
    } catch {
      setError(c("errGeneric"));
    } finally {
      setBusy(false);
    }
  }

  async function handleFactoryRegister(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (facPassword !== facConfirmPass) {
      setError(c("mismatchPass"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/factory/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          factoryName: facName,
          city: facCity,
          displayName: facDisplayName || undefined,
          username: facUsername,
          password: facPassword,
          remember,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : c("errGeneric"));
        return;
      }
      location.href = "/factory";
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
      setFactoryInfo(null);
    } finally {
      setBusy(false);
    }
  }

  function fillOwnerDemo() {
    setRole("owner");
    setMethod("password");
    setMode("login");
    setUsername("admin");
    setPassword("123456");
    setError("");
    setNotice("");
    setZhihuParamNotice(null);
  }

  function fillFactoryDemo(u: string) {
    setRole("factory");
    setFactoryMode("login");
    setFacUsername(u);
    setFacPassword("Foshan2026!");
    setError("");
    setNotice("");
  }

  async function handleJudgeSession() {
    setError("");
    setNotice("");
    setZhihuParamNotice(null);
    setJudgeBusy(true);
    try {
      const res = await fetch("/api/auth/judge-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceNewJudge: Boolean(user) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.homeId) {
        setError(typeof data.error === "string" ? data.error : c("errGeneric"));
        return;
      }
      const target = data.designId
        ? `/h/${encodeURIComponent(String(data.homeId))}?plan=${encodeURIComponent(String(data.designId))}`
        : `/h/${encodeURIComponent(String(data.homeId))}`;
      location.href = target;
    } catch {
      setError(c("errGeneric"));
    } finally {
      setJudgeBusy(false);
    }
  }

  function handleZhihuClick() {
    setError("");
    setNotice("");
    // Always hit the server-side /api/auth/zhihu/start route:
    // - If configured, it issues the HttpOnly CSRF state cookie and 302s to Zhihu OAuth.
    // - If unconfigured, it cleanly 302s back to /login?zhihu_oauth=unconfigured where we show the notice.
    location.href = `/api/auth/zhihu/start?next=${encodeURIComponent(nextPath || "/")}`;
  }

  const zhihuErrorText =
    zhihuReason === "account_unverified"
      ? c("zhihuUnverifiedNotice")
      : zhihuReason === "invalid_state"
        ? c("zhihuStateNotice")
        : zhihuReason === "access_denied"
          ? c("zhihuDeniedNotice")
          : c("zhihuErrorNotice");

  const activeNotice =
    notice ||
    (zhihuParamNotice === "unconfigured"
      ? c("zhihuUnconfiguredNotice")
      : zhihuParamNotice === "error"
        ? zhihuErrorText
        : initialReason === "private"
          ? c("privatePlanNotice")
          : "");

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
                data-testid="login-tab-owner"
                onClick={() => { setRole("owner"); setError(""); setNotice(""); }}
              >
                {c("roleOwner")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={role === "factory"}
                data-testid="login-tab-factory"
                onClick={() => { setRole("factory"); setError(""); setNotice(""); setZhihuParamNotice(null); }}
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
                  <button
                    type="button"
                    className="btn-pill ghost"
                    data-testid="judge-session-btn"
                    disabled={busy || judgeBusy}
                    onClick={() => void handleJudgeSession()}
                  >
                    {judgeBusy ? c("judgeSessionBusy") : c("judgeSessionBtn")}
                  </button>
                  {factoryInfo && (
                    <a className="btn-pill ghost" href="/factory">
                      {c("continueToFactory")}（{factoryInfo.name}）
                    </a>
                  )}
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

                  {activeNotice && (
                    <p
                      className={`login-alert ${zhihuParamNotice === "error" ? "error" : "info"}`}
                      role={zhihuParamNotice === "error" ? "alert" : "status"}
                      data-testid={zhihuParamNotice ? "zhihu-oauth-notice" : undefined}
                    >
                      {activeNotice}
                    </p>
                  )}

                  <div
                    className="login-judge-banner"
                    style={{
                      background: "linear-gradient(135deg, rgba(14,165,233,0.08) 0%, rgba(16,185,129,0.08) 100%)",
                      border: "1px solid rgba(14,165,233,0.28)",
                      borderRadius: 12,
                      padding: "12px 14px",
                      marginBottom: 14,
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <button
                      type="button"
                      className="btn-pill primary large login-submit"
                      data-testid="judge-session-btn"
                      disabled={busy || judgeBusy}
                      onClick={() => void handleJudgeSession()}
                    >
                      {judgeBusy ? c("judgeSessionBusy") : c("judgeSessionBtn")}
                    </button>
                    <span className="muted tiny" style={{ lineHeight: 1.45 }}>
                      {c("judgeSessionHint")}
                    </span>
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

                      <button type="submit" className="btn-pill primary large login-submit" disabled={busy || judgeBusy}>
                        {busy ? c("submitting") : mode === "register" ? c("submitRegister") : c("submitLogin")}
                      </button>

                      {mode === "login" && (
                        <button type="button" className="login-demo-fill" onClick={fillOwnerDemo}>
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
                      data-testid="login-zhihu-btn"
                      data-zhihu-configured={zhihuStatusChecked ? String(zhihuOAuthReady) : "pending"}
                      onClick={handleZhihuClick}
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
              /* B2B Foshan Factory Login / Registration Tab */
              <div className="login-factory-block">
                <div className="login-title-block">
                  <h1>{factoryMode === "register" ? c("factoryRegTitle") : c("factoryTitle")}</h1>
                  <p className="muted small">{c("factorySub")}</p>
                </div>

                {factoryInfo ? (
                  <div className="login-signed-box">
                    <p className="muted small">
                      {c("alreadySignedIn")}：<b>{user?.displayName}</b> · {factoryInfo.name}
                    </p>
                    <a className="btn-pill primary large login-submit" href="/factory">
                      {c("continueToFactory")}
                    </a>
                    <button type="button" className="btn-pill ghost" disabled={busy} onClick={() => void handleLogout()}>
                      {c("switchAccount")}
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="login-method-tabs" role="tablist">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={factoryMode === "login"}
                        data-testid="factory-subtab-login"
                        onClick={() => { setFactoryMode("login"); setError(""); setNotice(""); }}
                      >
                        {c("factoryTabLogin")}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={factoryMode === "register"}
                        data-testid="factory-subtab-register"
                        onClick={() => { setFactoryMode("register"); setError(""); setNotice(""); }}
                      >
                        {c("factoryTabReg")}
                      </button>
                    </div>

                    {factoryMode === "login" ? (
                      <form className="login-form" onSubmit={(e) => void handleFactoryLogin(e)}>
                        <div className="login-input-wrap">
                          <input
                            name="factoryUsername"
                            type="text"
                            autoComplete="username"
                            required
                            maxLength={32}
                            value={facUsername}
                            onChange={(e) => setFacUsername(e.target.value)}
                            placeholder={c("userPlaceholder")}
                            aria-label={c("userPlaceholder")}
                          />
                        </div>
                        <div className="login-input-wrap has-toggle">
                          <input
                            name="factoryPassword"
                            type={showPass ? "text" : "password"}
                            autoComplete="current-password"
                            required
                            maxLength={128}
                            value={facPassword}
                            onChange={(e) => setFacPassword(e.target.value)}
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

                        {error && <p className="login-alert error" role="alert">{error}</p>}

                        <button type="submit" className="btn-pill primary large login-submit" disabled={busy} data-testid="factory-login-submit">
                          {busy ? c("submitting") : c("factoryEnter")}
                        </button>

                        <div className="login-factory-quick">
                          <span className="muted tiny">{c("factoryQuickLabel")}</span>
                          <div className="login-quick-pills">
                            {FACTORY_QUICK_ROLES.map((item) => (
                              <button
                                key={item.username}
                                type="button"
                                className="login-demo-fill small"
                                data-testid={`quick-fill-${item.id}`}
                                onClick={() => fillFactoryDemo(item.username)}
                              >
                                {item.label[lang as Lang]}（{item.username}）
                              </button>
                            ))}
                          </div>
                        </div>
                      </form>
                    ) : (
                      <form className="login-form" onSubmit={(e) => void handleFactoryRegister(e)}>
                        <div className="login-input-wrap">
                          <input
                            name="factoryName"
                            type="text"
                            required
                            minLength={2}
                            maxLength={60}
                            value={facName}
                            onChange={(e) => setFacName(e.target.value)}
                            placeholder={c("factoryNamePh")}
                            aria-label={c("factoryNamePh")}
                          />
                        </div>
                        <div className="login-input-wrap">
                          <input
                            name="factoryCity"
                            type="text"
                            maxLength={32}
                            value={facCity}
                            onChange={(e) => setFacCity(e.target.value)}
                            placeholder={c("factoryCityPh")}
                            aria-label={c("factoryCityPh")}
                          />
                        </div>
                        <div className="login-input-wrap">
                          <input
                            name="factoryDisplayName"
                            type="text"
                            maxLength={40}
                            value={facDisplayName}
                            onChange={(e) => setFacDisplayName(e.target.value)}
                            placeholder={c("factoryAdminNamePh")}
                            aria-label={c("factoryAdminNamePh")}
                          />
                        </div>
                        <div className="login-input-wrap">
                          <input
                            name="factoryRegUsername"
                            type="text"
                            required
                            minLength={3}
                            maxLength={32}
                            value={facUsername}
                            onChange={(e) => setFacUsername(e.target.value)}
                            placeholder={c("factoryAdminUserPh")}
                            aria-label={c("factoryAdminUserPh")}
                          />
                        </div>
                        <div className="login-input-wrap has-toggle">
                          <input
                            name="factoryRegPassword"
                            type={showPass ? "text" : "password"}
                            required
                            minLength={6}
                            maxLength={128}
                            value={facPassword}
                            onChange={(e) => setFacPassword(e.target.value)}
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
                        <div className="login-input-wrap">
                          <input
                            name="factoryRegConfirm"
                            type={showPass ? "text" : "password"}
                            required
                            minLength={6}
                            maxLength={128}
                            value={facConfirmPass}
                            onChange={(e) => setFacConfirmPass(e.target.value)}
                            placeholder={c("confirmPlaceholder")}
                            aria-label={c("confirmPlaceholder")}
                          />
                        </div>

                        {error && <p className="login-alert error" role="alert">{error}</p>}

                        <button type="submit" className="btn-pill primary large login-submit" disabled={busy} data-testid="factory-register-submit">
                          {busy ? c("submitting") : c("factoryRegSubmit")}
                        </button>
                      </form>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          <p className="login-privacy muted tiny">{c("privacyFooter")}</p>
        </section>
      </main>
    </div>
  );
}
