"use client";

// Modern Kujiale / Coohom Pure-White Tech Login Page (2-Column Architectural Showcase + Minimal White Card)
// 2C Homeowner: Zhihu OAuth + 1-Click Isolated Judge Sandbox ONLY (zero 2C username/password or registration)
// 2B Foshan Factory: Full username/password login, 2B factory registration & 4-role demo quick-fill
import { useEffect, useState, type FormEvent } from "react";
import type { AuthUser } from "@/lib/auth";
import type { FactoryRole } from "@/lib/factoryAuth";
import type { Lang } from "@/lib/home/types";
import { KanshanLogo } from "./KanshanLogo";
import { KanshanMascot } from "./KanshanMascot";
import { Brand, LangSwitch, useLang } from "./ui";

const isJudgeAccount = (u: Pick<AuthUser, "username"> | null | undefined): boolean =>
  Boolean(u && /^judge_[a-f0-9]{8}$/i.test(u.username));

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
  tryDemo: { en: "Browse demo showcase", "zh-Hans": "只读浏览示范屋", "zh-Hant": "唯讀瀏覽示範屋", ja: "デモを見学する" },
  landedTitle: { en: "Transparent Landed Cost", "zh-Hans": "到岸价透明核算", "zh-Hant": "到岸價透明核算", ja: "到着総額の透明試算" },
  landedCheck: { en: "Voltage & doorway dimensions verified", "zh-Hans": "电压与入户尺寸已核对", "zh-Hant": "電壓與入戶尺寸已核對", ja: "電圧・搬入寸法を確認済み" },
  pillar1: { en: "3D Layout & MEP X-Ray", "zh-Hans": "3D 实时摆放与水电透视", "zh-Hant": "3D 即時擺放與水電透視", ja: "3D 配置・設備透視" },
  pillar2: { en: "Foshan Factory Direct Quotes", "zh-Hans": "佛山源头工厂直连报价", "zh-Hant": "佛山源頭工廠直連報價", ja: "仏山工場の直接見積" },
  pillar3: { en: "6-Sheet CAD & Compliance", "zh-Hans": "6 联施工图与新港日美合规", "zh-Hant": "6 聯施工圖與新港日美合規", ja: "6面施工図・各国規格対応" },
  roleOwner: { en: "Homeowner", "zh-Hans": "业主登录", "zh-Hant": "業主登入", ja: "オーナー" },
  roleFactory: { en: "Foshan Factory", "zh-Hans": "佛山合作工厂", "zh-Hant": "佛山合作工廠", ja: "仏山提携工場" },
  ownerTitle: { en: "Sign in to your home studio", "zh-Hans": "登录你的房屋工作台", "zh-Hant": "登入你的房屋工作台", ja: "住まいスタジオにログイン" },
  ownerSub: {
    en: "Zhihu OAuth real-name sign-in · Cloud sync for 3D plans, landed costs & factory quotes",
    "zh-Hans": "业主端采用知乎账号一键登录，云端同步户型方案、3D 摆放与佛山工厂回价单",
    "zh-Hant": "業主端採用知乎帳號一鍵登入，雲端同步戶型方案、3D 擺放與佛山工廠回價單",
    ja: "知乎 OAuth ログインで間取り・3D 配置・工場見積をクラウド同期",
  },
  zhihuPrimaryBtn: {
    en: "Sign in with Zhihu",
    "zh-Hans": "知乎账号一键登录",
    "zh-Hant": "知乎帳號一鍵登入",
    ja: "知乎アカウントでログイン",
  },
  zhihuPendingBadge: {
    en: "Pending OAuth Keys",
    "zh-Hans": "待接入凭证",
    "zh-Hant": "待接入憑證",
    ja: "認証キー待ち",
  },
  zhihuReadySub: {
    en: "Official Zhihu OAuth 2.0 real-name sign-in · Automatically migrates your sandbox homes",
    "zh-Hans": "知乎官方 OAuth 2.0 实名登录，绑定后自动同步并保留沙盒中的全部房屋方案",
    "zh-Hant": "知乎官方 OAuth 2.0 實名登入，綁定後自動同步並保留沙盒中的全部房屋方案",
    ja: "知乎公式 OAuth 2.0 実名ログイン（サンドボックス内のプランを自動移行）",
  },
  zhihuPendingSub: {
    en: "Automatically enabled once official Zhihu OAuth credentials are configured — use the 1-Click Isolated Sandbox below.",
    "zh-Hans": "接入知乎官方 OAuth 凭证后自动启用，当前请使用下方一键独立体验沙盒",
    "zh-Hant": "接入知乎官方 OAuth 憑證後自動啟用，目前請使用下方一鍵獨立體驗沙盒",
    ja: "知乎公式 OAuth 認証情報の設定後に自動有効化されます。現在は下のワンクリック独立体験サンドボックスをご利用ください。",
  },
  zhihuUnconfiguredNotice: {
    en: "Zhihu OAuth credentials are not configured on this server yet. Please use the 1-Click Isolated Sandbox below to start immediately.",
    "zh-Hans": "当前环境尚未配置知乎官方 OAuth 凭证。请直接点击下方「评委 / 体验官一键独立沙盒（免密隔离）」立即体验全流程。",
    "zh-Hant": "目前環境尚未設定知乎官方 OAuth 憑證。請直接點擊下方「評委 / 體驗官一鍵獨立沙盒（免密隔離）」立即體驗全流程。",
    ja: "この環境では知乎 OAuth 認証情報が未設定です。下のワンクリック独立体験サンドボックスからすぐにお試しいただけます。",
  },
  zhihuErrorNotice: {
    en: "Zhihu OAuth sign-in did not complete (account verification or authorization expired). Use the 1-Click Isolated Sandbox below to start immediately.",
    "zh-Hans": "知乎授权登录未能完成（可能是当前知乎账号尚未实名/未绑定手机号，或授权状态已过期）。建议直接点击下方「评委 / 体验官一键独立沙盒（免密隔离）」秒进体验。",
    "zh-Hant": "知乎授權登入未能完成（可能是目前知乎帳號尚未實名/未綁定手機號，或授權狀態已過期）。建議直接點擊下方「評委 / 體驗官一鍵獨立沙盒（免密隔離）」立即體驗。",
    ja: "知乎 OAuth ログインが完了しませんでした。下のワンクリック独立体験サンドボックスをご利用ください。",
  },
  zhihuUnverifiedNotice: {
    en: "Zhihu authorization could not verify real-name / phone binding on this account. Use the 1-Click Isolated Sandbox below immediately.",
    "zh-Hans": "知乎授权未通过：当前知乎账号可能尚未完成实名或手机号绑定。请直接点击下方「评委 / 体验官一键独立沙盒（免密隔离）」，无需绑定即可立即体验全流程。",
    "zh-Hant": "知乎授權未通過：目前知乎帳號可能尚未完成實名或手機號綁定。請直接點擊下方「評委 / 體驗官一鍵獨立沙盒（免密隔離）」立即體驗。",
    ja: "この知乎アカウントは実名・電話番号未認証のためログインできませんでした。下のワンクリック独立体験サンドボックスをご利用ください。",
  },
  zhihuStateNotice: {
    en: "Zhihu sign-in session expired or state check failed. Please retry Zhihu sign-in or use the 1-Click Isolated Sandbox below.",
    "zh-Hans": "知乎登录状态校验已过期或失效，请重试知乎登录，或直接点击下方「评委 / 体验官一键独立沙盒（免密隔离）」进入工作台。",
    "zh-Hant": "知乎登入狀態校驗已過期或失效，請重試知乎登入，或直接點擊下方「評委 / 體驗官一鍵獨立沙盒（免密隔離）」進入工作台。",
    ja: "知乎ログインの検証期限が切れました。再試行するか、下のワンクリック独立体験サンドボックスをご利用ください。",
  },
  zhihuDeniedNotice: {
    en: "Zhihu authorization was cancelled. You can retry anytime or use the 1-Click Isolated Sandbox below.",
    "zh-Hans": "你已取消知乎授权登录。可随时重试，或直接点击下方「评委 / 体验官一键独立沙盒（免密隔离）」进入工作台。",
    "zh-Hant": "你已取消知乎授權登入。可隨時重試，或直接點擊下方「評委 / 體驗官一鍵獨立沙盒（免密隔離）」進入工作台。",
    ja: "知乎ログインがキャンセルされました。再試行するか、下のワンクリック独立体験サンドボックスをご利用ください。",
  },
  sandboxDivider: {
    en: "Or start instantly without credentials",
    "zh-Hans": "评委 / 体验官免密极速通道",
    "zh-Hant": "評委 / 體驗官免密極速通道",
    ja: "審査員・体験者向け即時サンドボックス",
  },
  judgeSessionBtn: {
    en: "⚡ 1-Click Isolated Judge / Reviewer Sandbox (Passwordless)",
    "zh-Hans": "⚡ 评委 / 体验官一键独立沙盒（免密隔离）",
    "zh-Hant": "⚡ 評委 / 體驗官一鍵獨立沙盒（免密隔離）",
    ja: "⚡ 審査員・体験者ワンクリック独立サンドボックス（パスワード不要）",
  },
  judgeSessionBusy: {
    en: "Creating isolated sandbox workspace…",
    "zh-Hans": "正在生成独立体验沙盒空间…",
    "zh-Hant": "正在生成獨立體驗沙盒空間…",
    ja: "独立体験ワークスペースを作成中…",
  },
  judgeSessionHint: {
    en: "Creates a private judge_* workspace + cloned SG Tengah HDB 4-Room demo home + dedicated Foshan factory order — zero collision between concurrent judges.",
    "zh-Hans": "每次点击自动创建独立 judge_* 空间 + 专属登加四房示范屋副本 + 独立佛山工厂排产单，多位评委并发零冲突",
    "zh-Hant": "每次點擊自動建立獨立 judge_* 空間 + 專屬登加四房示範屋副本 + 獨立佛山工廠排產單，多位評委並發零衝突",
    ja: "クリックごとに専用 judge_* 空間・登加 HDB デモ複製・専用仏山工場オーダーを発行し、複数審査員の同時利用でも競合しません。",
  },
  tryDemoPrefix: { en: "Or ", "zh-Hans": "或先只读浏览 ", "zh-Hant": "或先唯讀瀏覽 ", ja: "または先に " },
  tryDemoInline: { en: "preview the SG 4-Room demo home", "zh-Hans": "新加坡 4-Room 官方示范屋", "zh-Hant": "新加坡 4-Room 官方示範屋", ja: "シンガポール 4-Room 公式デモを見る" },
  factorySwitchLink: {
    en: "Foshan Factory Portal (2B) →",
    "zh-Hans": "佛山合作工厂员工（2B）登录 →",
    "zh-Hant": "佛山合作工廠員工（2B）登入 →",
    ja: "仏山提携工場（2B）ログイン →",
  },
  privacyFooter: {
    en: "Privacy: Cross-border B2B tenant isolation — homeowner PII is strictly redacted from factory portals",
    "zh-Hans": "隐私保护：跨境 B2B 实名认证与租户隔离，工厂端严禁接触业主姓名、电话与地址",
    "zh-Hant": "隱私保護：跨境 B2B 實名認證與租戶隔離，工廠端嚴禁接觸業主姓名、電話與地址",
    ja: "プライバシー保護：B2B テナント分離により工場側へ個人情報は非公開",
  },
  // 2B Foshan Factory tab copy (kept 100% intact)
  userPlaceholder: { en: "Factory account username", "zh-Hans": "请输入工厂账号 / 用户名", "zh-Hant": "請輸入工廠帳號 / 使用者名稱", ja: "工場アカウント / ユーザー名" },
  passPlaceholder: { en: "Password", "zh-Hans": "请输入密码", "zh-Hant": "請輸入密碼", ja: "パスワード" },
  confirmPlaceholder: { en: "Confirm password", "zh-Hans": "请再次输入密码", "zh-Hant": "請再次輸入密碼", ja: "パスワード（確認）" },
  showPass: { en: "Show password", "zh-Hans": "显示密码", "zh-Hant": "顯示密碼", ja: "パスワードを表示" },
  hidePass: { en: "Hide password", "zh-Hans": "隐藏密码", "zh-Hant": "隱藏密碼", ja: "パスワードを隠す" },
  submitting: { en: "Signing in…", "zh-Hans": "正在登录…", "zh-Hant": "正在登入…", ja: "ログイン中…" },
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
  authRequiredNotice: {
    en: "Please sign in before creating, editing, or exporting designs (Zhihu OAuth or 1-Click Judge Sandbox).",
    "zh-Hans": "请先登录后再创建、编辑或导出方案（支持知乎账号登录或评委一键独立沙盒）。",
    "zh-Hant": "請先登入後再建立、編輯或匯出方案（支援知乎帳號登入或評委一鍵獨立沙盒）。",
    ja: "作成・編集・出力を行うにはログインしてください（知乎 OAuth またはワンクリック審査員サンドボックス）。",
  },
  judgeUpgradeZhihu: {
    en: "Bind Zhihu account to keep sandbox designs permanently",
    "zh-Hans": "绑定知乎账号，永久保存当前沙盒方案",
    "zh-Hant": "綁定知乎帳號，永久儲存目前沙盒方案",
    ja: "知乎アカウント連携でサンドボックス設計を永久保存",
  },
  judgeUpgradePending: {
    en: "Zhihu OAuth binding activates automatically once official credentials are configured (all sandbox designs migrate seamlessly).",
    "zh-Hans": "接入知乎官方 OAuth 凭证后，可在此一键绑定知乎账号并自动迁移当前沙盒中的全部房屋方案。",
    "zh-Hant": "接入知乎官方 OAuth 憑證後，可在此一鍵綁定知乎帳號並自動遷移目前沙盒中的全部房屋方案。",
    ja: "知乎公式 OAuth 認証情報の設定後、ここで連携するとサンドボックス内の設計が自動移行されます。",
  },
} as const;

type CopyKey = keyof typeof COPY;

function ZhihuIcon({ inverted = false }: { inverted?: boolean }) {
  return (
    <span className={`zhihu-icon${inverted ? " inverted" : ""}`} aria-hidden="true">
      知
    </span>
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
  {
    id: "factory-b",
    username: "foshan_b_boss",
    label: { en: "Factory B Owner", "zh-Hans": "B 厂厂长（隔离）", "zh-Hant": "B 廠廠長（隔離）", ja: "B工場長（分離）" },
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
  const [factoryMode, setFactoryMode] = useState<"login" | "register">("login");

  // 2B Factory auth form
  const [facUsername, setFacUsername] = useState("");
  const [facPassword, setFacPassword] = useState("");
  const [facConfirmPass, setFacConfirmPass] = useState("");
  const [facName, setFacName] = useState("");
  const [facCity, setFacCity] = useState("佛山顺德");
  const [facDisplayName, setFacDisplayName] = useState("");
  const [showPass, setShowPass] = useState(false);

  // Zhihu OAuth live configuration status (probed from /api/auth/zhihu/status)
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
    fetch("/api/auth/zhihu/status", { cache: "no-store" })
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
          remember: true,
          requireFactory: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : c("errGeneric"));
        return;
      }
      if (!data.factory) {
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
          remember: true,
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

  function fillFactoryDemo(u: string) {
    setRole("factory");
    setFactoryMode("login");
    setFacUsername(u);
    setFacPassword("Foshan2026!");
    setError("");
    setNotice("");
  }

  async function handleJudgeSession(opts?: { forceNewJudge?: boolean }) {
    setError("");
    setNotice("");
    setZhihuParamNotice(null);
    setJudgeBusy(true);
    try {
      const res = await fetch("/api/auth/judge-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts?.forceNewJudge === true ? { forceNewJudge: true } : {}),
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

  const zhihuStartHref = `/api/auth/zhihu/start?next=${encodeURIComponent(nextPath || "/")}`;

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
          : initialReason === "auth_required"
            ? c("authRequiredNotice")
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
            <div className="login-mascot-welcome" data-testid="login-mascot-lockup">
              <div className="login-mascot-icons">
                <KanshanLogo size={36} variant="badge" animated label={c("brandName")} />
                <KanshanMascot variant="avatar" mood="wave" size={44} alt="看山北极狐吉祥物" />
              </div>
              <div className="login-mascot-copy">
                <b>{c("brandName")} · 刘看山 AI 家装顾问</b>
                <span>{c("brandSub")}</span>
              </div>
            </div>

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
                  {isJudgeAccount(user) && (
                    zhihuOAuthReady ? (
                      <a
                        href={zhihuStartHref}
                        className="btn-pill large login-submit login-zhihu-primary"
                        data-testid="login-zhihu-btn"
                        data-zhihu-configured="true"
                      >
                        <ZhihuIcon inverted />
                        <span>{c("judgeUpgradeZhihu")}</span>
                      </a>
                    ) : (
                      <p className="muted tiny login-zhihu-upgrade-hint" data-testid="login-zhihu-upgrade-hint">
                        {c("judgeUpgradePending")}
                      </p>
                    )
                  )}
                  <button
                    type="button"
                    className="btn-pill ghost"
                    data-testid="judge-session-btn"
                    disabled={busy || judgeBusy}
                    onClick={() => void handleJudgeSession()}
                  >
                    {judgeBusy
                      ? c("judgeSessionBusy")
                      : isJudgeAccount(user)
                        ? c("judgeSessionBtn")
                        : "在当前账号下克隆一套示范屋实测（保留登录态）"}
                  </button>
                  {!isJudgeAccount(user) && (
                    <button
                      type="button"
                      className="btn-pill ghost"
                      data-testid="judge-session-force-new-btn"
                      disabled={busy || judgeBusy}
                      onClick={() => {
                        if (window.confirm("当前已登录正式账号，确定要切换为全新的临时评委独立沙盒吗？")) {
                          void handleJudgeSession({ forceNewJudge: true });
                        }
                      }}
                    >
                      创建新的独立评委沙盒（切换为临时账号）
                    </button>
                  )}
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
                <div className="login-owner-converged" data-testid="owner-zhihu-only-card">
                  <div className="login-title-block">
                    <h1>{c("ownerTitle")}</h1>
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

                  {error && <p className="login-alert error" role="alert">{error}</p>}

                  {/* Primary CTA: Zhihu OAuth */}
                  <div className={`login-zhihu-block${zhihuOAuthReady ? " is-ready" : " is-pending"}`}>
                    {zhihuOAuthReady ? (
                      <a
                        href={zhihuStartHref}
                        className="btn-pill large login-submit login-zhihu-primary"
                        data-testid="login-zhihu-btn"
                        data-zhihu-configured="true"
                      >
                        <ZhihuIcon inverted />
                        <span>{c("zhihuPrimaryBtn")}</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="btn-pill large login-submit login-zhihu-pending"
                        data-testid="login-zhihu-btn"
                        data-zhihu-configured={zhihuStatusChecked ? "false" : "pending"}
                        disabled
                        aria-disabled="true"
                      >
                        <ZhihuIcon />
                        <span>{c("zhihuPrimaryBtn")}</span>
                        <span className="login-zhihu-badge">{c("zhihuPendingBadge")}</span>
                      </button>
                    )}
                    <span className="muted tiny login-zhihu-sub" data-testid="login-zhihu-subtitle">
                      {zhihuOAuthReady ? c("zhihuReadySub") : c("zhihuPendingSub")}
                    </span>
                  </div>

                  <div className="login-divider">
                    <span>{c("sandboxDivider")}</span>
                  </div>

                  {/* Fallback CTA: 1-Click Isolated Judge / Reviewer Sandbox */}
                  <div className="login-judge-banner">
                    <button
                      type="button"
                      className={`btn-pill ${zhihuOAuthReady ? "ghost" : "primary"} large login-submit`}
                      data-testid="judge-session-btn"
                      disabled={busy || judgeBusy}
                      onClick={() => void handleJudgeSession()}
                    >
                      {judgeBusy ? c("judgeSessionBusy") : c("judgeSessionBtn")}
                    </button>
                    <span className="muted tiny login-judge-hint">
                      {c("judgeSessionHint")}
                    </span>
                  </div>

                  <div className="login-helper">
                    <span>
                      {c("tryDemoPrefix")}
                      <a className="login-inline-link" href="/">{c("tryDemoInline")}</a>
                    </span>
                    <span className="login-helper-sep" aria-hidden="true">·</span>
                    <button
                      type="button"
                      className="login-inline-link"
                      data-testid="switch-to-factory-link"
                      onClick={() => {
                        setRole("factory");
                        setError("");
                        setNotice("");
                        setZhihuParamNotice(null);
                      }}
                    >
                      {c("factorySwitchLink")}
                    </button>
                  </div>
                </div>
              )
            ) : (
              /* B2B Foshan Factory Login / Registration Tab (100% Intact) */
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
