"use client";

// Modern Kujiale / Coohom Product Homepage + Animated Hero Stage + Arctic Fox Mascot + 3D Showroom Gallery + My Projects
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { HeroKpiStats } from "@/lib/home/heroKpis";
import type { HomeSummary, PlanSummary } from "@/lib/home/summary";
import type { Lang } from "@/lib/home/types";
import { fmtArea } from "@/lib/home/units";
import { appendDemoQuery } from "@/lib/home/demoScript"; // Demo Mode
import { resolvePublicAssetUrl } from "@/lib/home/assetUrl";
import { useActionDialog } from "./ActionDialog";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { useAuth } from "@/components/auth/AuthProvider";
import { KanshanLogo } from "./KanshanLogo";
import { KanshanMascot, type KanshanAction } from "./KanshanMascot";
import { HeroSpatialCanvas } from "./HeroSpatialCanvas";
import { HeroBentoShowcase } from "./HeroBentoShowcase";
import { ZhihuInsightsCard } from "./ZhihuInsightsCard";
import { useScrollReveal } from "./useScrollReveal";
import { GITHUB_REPO_URL, OPEN_SOURCE_PAGE_PATH, OSS_COPY } from "@/lib/openSource";
import { Brand, GitHubIcon, Icon, LangSwitch, PlanOutlineSvg, ago, checkLabel, count, displayHomeName, money, useLang, type IconName, type Translate } from "./ui";

const HACKATHON_S3_PLAZA_URL =
  process.env.NEXT_PUBLIC_S3_PLAZA_URL ||
  "https://www.zhihu.com/hackathon/project/30210?activity_code=zhihu_hackathon_2026_p3";

const HACKATHON_PLAZA_COPY: Record<Lang, string> = {
  en: "Zhihu Hackathon S3 Entry · View Project, Upvote & Comment ↗",
  "zh-Hans": "知乎黑客松 S3 参赛作品 · 去作品页点赞评论 / 体验反馈 ↗",
  "zh-Hant": "知乎黑客松 S3 參賽作品 · 去作品頁點讚評論 / 體驗反饋 ↗",
  ja: "知乎ハッカソン S3 応募作品 · 作品ページで応援・フィードバック ↗",
};

const HERO_CINEMA_COPY: Record<
  Lang,
  {
    eyebrow: string;
    plazaShort: string;
    headlineLine1: string;
    headlineLine2: string;
    subtitle: string;
    ctaGuided: string;
    ctaGuidedOpening: string;
    ctaShowroom: string;
    ctaShowroomOpening: string;
    ctaCreateLink: string;
    floatingTopLeft: string;
    floatingTopRight: string;
    scanningBadge: string;
  }
> = {
  "zh-Hans": {
    eyebrow: "知乎黑客松 S3 · 湾区共创季参赛作品",
    plazaShort: "参赛作品 ↗",
    headlineLine1: "AI 空间造家",
    headlineLine2: "从毛坯到佛山直采",
    subtitle: "6 轮对话生成精装 3D 与 MiniMax-H3 实景视频 · 1.62m 第一人称漫游 · 5GHz Wi-Fi 热力图 · 佛山源头工厂直连核价",
    ctaGuided: "观看 6 轮 AI 对话演练",
    ctaGuidedOpening: "正在启动 6 轮 AI 演练…",
    ctaShowroom: "浏览 3D 精装示范屋",
    ctaShowroomOpening: "正在打开 3D 示范屋…",
    ctaCreateLink: "新建我的户型方案",
    floatingTopLeft: "✦ 毛坯 → 精装实时演进",
    floatingTopRight: "🚶 1.62m 第一人称漫游",
    scanningBadge: "AI 空间重构中",
  },
  "zh-Hant": {
    eyebrow: "知乎黑客松 S3 · 灣區共創季參賽作品",
    plazaShort: "參賽作品 ↗",
    headlineLine1: "AI 空間造家",
    headlineLine2: "從毛坯到佛山直採",
    subtitle: "6 輪對話生成精裝 3D 與 MiniMax-H3 實景影片 · 1.62m 第一人稱漫遊 · 5GHz Wi-Fi 熱力圖 · 佛山源頭工廠直連核價",
    ctaGuided: "觀看 6 輪 AI 對話演練",
    ctaGuidedOpening: "正在啟動 6 輪 AI 演練…",
    ctaShowroom: "瀏覽 3D 精裝示範屋",
    ctaShowroomOpening: "正在打開 3D 示範屋…",
    ctaCreateLink: "新建我的戶型方案",
    floatingTopLeft: "✦ 毛坯 → 精裝即時演進",
    floatingTopRight: "🚶 1.62m 第一人稱漫遊",
    scanningBadge: "AI 空間重構中",
  },
  en: {
    eyebrow: "Zhihu Hackathon S3 · Bay Area Co-Creation",
    plazaShort: "S3 Project ↗",
    headlineLine1: "AI Spatial Homes",
    headlineLine2: "Bare Shell to Foshan Direct",
    subtitle: "6-turn AI 3D staging & MiniMax-H3 video · 1.62m 1st-person walkthrough · 5GHz Wi-Fi heatmap · Direct Foshan pricing",
    ctaGuided: "Watch 6-Turn AI Demo",
    ctaGuidedOpening: "Launching 6-Turn AI Demo…",
    ctaShowroom: "Explore 3D Showroom",
    ctaShowroomOpening: "Opening 3D Showroom…",
    ctaCreateLink: "Create my own floorplan",
    floatingTopLeft: "✦ Bare Shell → Live Showroom",
    floatingTopRight: "🚶 1.62m 1st-Person Roam",
    scanningBadge: "AI Reconstructing",
  },
  ja: {
    eyebrow: "知乎ハッカソン S3 · ベイエリア共創作品",
    plazaShort: "応募作品 ↗",
    headlineLine1: "AI 空間ホーム設計",
    headlineLine2: "空室から仏山工場直結へ",
    subtitle: "6ターン対話で精装3D＆MiniMax-H3動画生成 · 1.62m一人称散策 · 5GHz Wi-Fiヒートマップ · 仏山工場直結",
    ctaGuided: "6ターン AI 対話デモを見る",
    ctaGuidedOpening: "6ターン AI デモを起動中…",
    ctaShowroom: "3D モデルルームを見る",
    ctaShowroomOpening: "3D モデルルームを開いています…",
    ctaCreateLink: "自分の間取りプランを作成",
    floatingTopLeft: "✦ 空室 → 精装リアルタイム演進",
    floatingTopRight: "🚶 1.62m 一人称ウォークスルー",
    scanningBadge: "AI 空間再構築中",
  },
};

const HERO_QUICK_HOOK_COPY: Record<
  Lang,
  {
    label: string;
    upload: string;
    p2br: string;
    p3br: string;
    p4br: string;
    mobileCreate: string;
    mobileLogin: string;
  }
> = {
  "zh-Hans": {
    label: "30 秒测我家 3D 方案与预算",
    upload: "传我家户型图",
    p2br: "两房 (~75㎡)",
    p3br: "三房 (~105㎡)",
    p4br: "四房/别墅 (~145㎡+)",
    mobileCreate: "免费设计我家",
    mobileLogin: "知乎一键登录",
  },
  "zh-Hant": {
    label: "30 秒測我家 3D 方案與預算",
    upload: "傳我家戶型圖",
    p2br: "兩房 (~75㎡)",
    p3br: "三房 (~105㎡)",
    p4br: "四房/別墅 (~145㎡+)",
    mobileCreate: "免費設計我家",
    mobileLogin: "知乎一鍵登入",
  },
  en: {
    label: "Get Your 3D Plan & Budget in 30s",
    upload: "Upload Floorplan",
    p2br: "2-Bed (~75㎡)",
    p3br: "3-Bed (~105㎡)",
    p4br: "4-Bed / Villa (~145㎡+)",
    mobileCreate: "Design My Home",
    mobileLogin: "Sign in with Zhihu",
  },
  ja: {
    label: "30秒で自宅の3Dプラン＆予算を試算",
    upload: "間取り図を送信",
    p2br: "2LDK (~75㎡)",
    p3br: "3LDK (~105㎡)",
    p4br: "4LDK・戸建て (~145㎡+)",
    mobileCreate: "無料で自宅を設計",
    mobileLogin: "知乎でログイン",
  },
};

const QUICK_TRY_COPY = {
  pill: {
    en: "⚡ 30s Demo Tour (Read-Only 3D Showcase · Sign In with Zhihu to Edit)",
    "zh-Hans": "⚡ 30 秒 3D 样板间导览（只读浏览 · 知乎登录解锁编辑）",
    "zh-Hant": "⚡ 30 秒 3D 樣板間導覽（唯讀瀏覽 · 知乎登入解鎖編輯）",
    ja: "⚡ 30秒 3D デモ見学（閲覧専用・知乎ログインで編集）",
  },
  opening: {
    en: "Launching 30s Read-Only Demo Tour…",
    "zh-Hans": "正在进入 30 秒只读样板间导览…",
    "zh-Hant": "正在進入 30 秒唯讀樣板間導覽…",
    ja: "30秒デモツアーを起動中…",
  },
  hint: {
    en: "Passive read-only 3D showcase · Sign in with Zhihu to unlock editing, AI design & export",
    "zh-Hans": "支持只读浏览官方 3D 样板间 · 使用知乎账号登录解锁全套编辑、AI 设计与导出",
    "zh-Hant": "支援唯讀瀏覽官方 3D 樣板間 · 使用知乎帳號登入解鎖全套編輯、AI 設計與匯出",
    ja: "公式 3D モデルルームを閲覧可能・知乎ログインで全機能解放",
  },
} satisfies Record<string, Record<Lang, string>>;

const HERO_CYCLE_MS = 10_500;
const HERO_STAGE1_END_MS = 2_000;
const HERO_STAGE2_END_MS = 5_600;
const HERO_STAGE3_HOLD_END_MS = 9_800;

type HeroRevealStage = 1 | 2 | 3;

const HERO_STAGE_MASCOT_ACTION: Record<HeroRevealStage, KanshanAction> = {
  1: "idle",
  2: "laptop",
  3: "greet",
};

const HERO_STAGE_MASCOT_HOVER: Record<HeroRevealStage, KanshanAction> = {
  1: "sway",
  2: "ball",
  3: "sway",
};

const HERO_STAGE_SPEECHES: Record<Lang, Record<HeroRevealStage, string>> = {
  "zh-Hans": {
    1: "这套 95㎡ 毛坯空房，交给看山帮你 6 轮对话装成精装样板间并直出实景视频～",
    2: "正在同步生成硬装吊顶、水电点位与全屋软装摆位…",
    3: "精装样板间落地！支持第一人称进屋逛双卫厨房、点餐桌测尺码！",
  },
  "zh-Hant": {
    1: "呢間 95㎡ 毛坯空房，交畀看山幫你 6 輪對話裝成精裝示範單位兼直出實景影片～",
    2: "正在同步生成硬裝吊頂、水電點位與全屋軟裝擺位…",
    3: "精裝示範單位落地！支援第一人稱入屋逛雙衛廚房、點餐枱測尺碼！",
  },
  en: {
    1: "Hand this 95m² bare shell to Kanshan — 5 chat turns turn concrete into a full 3D showroom!",
    2: "Generating layered ceilings, 5-region MEP routing & full furniture staging in real time…",
    3: "Showroom complete! Walk inside in 1st-person or click any table to check clearances!",
  },
  ja: {
    1: "この95㎡のスケルトン空室も、看山と5回の対話で精装3Dモデルルームへ仕上げます！",
    2: "間接照明天井・水電配線・全室家具レイアウトをリアルタイム生成中…",
    3: "モデルルーム完成！一人称でキッチン・浴室を散策し、家具の通路幅も即計測できます！",
  },
};

const HERO_STAGE_COPY: Record<
  Lang,
  {
    bareAlt: string;
    dragHint: string;
    status1: string;
    status2: string;
    status3: string;
    manualStatus: string;
    pill1: string;
    pill2: string;
    pill3: string;
    pill1Short: string;
    pill2Short: string;
    pill3Short: string;
    pause: string;
    replay: string;
  }
> = {
  "zh-Hans": {
    bareAlt: "毛坯房水泥空房实景",
    dragHint: "左右拖拽对比毛坯与精装实景",
    status1: "当前：毛坯交付 · 水泥地坪 · 裸墙无家具",
    status2: "AI 蓝图水电激光扫描演进",
    status3: "精装样板间实景 · 全屋零穿模落地",
    manualStatus: "手动对比模式 · 拖拽分割线查看毛坯 / 精装",
    pill1: "01 毛坯空房",
    pill2: "02 AI 激光扫描",
    pill3: "03 精装实景",
    pill1Short: "01 毛坯",
    pill2Short: "02 扫描",
    pill3Short: "03 精装",
    pause: "暂停",
    replay: "重播",
  },
  "zh-Hant": {
    bareAlt: "毛坯房水泥空房實景",
    dragHint: "左右拖曳對比毛坯與精裝實景",
    status1: "當前：毛坯交付 · 水泥地坪 · 裸牆無傢俬",
    status2: "AI 藍圖水電激光掃描演進",
    status3: "精裝示範單位實景 · 全屋零穿模落地",
    manualStatus: "手動對比模式 · 拖曳分割線查看毛坯 / 精裝",
    pill1: "01 毛坯空房",
    pill2: "02 AI 掃描演進",
    pill3: "03 精裝實景",
    pill1Short: "01 毛坯",
    pill2Short: "02 掃描",
    pill3Short: "03 精裝",
    pause: "暫停",
    replay: "重播",
  },
  en: {
    bareAlt: "Raw concrete bare-shell apartment",
    dragHint: "Drag horizontally to compare bare shell vs finished showroom",
    status1: "Bare Shell · Raw Concrete Floor · Unfurnished",
    status2: "AI Blueprint & MEP Laser Scan",
    status3: "Finished 3D Showroom · Zero-Clip Staging",
    manualStatus: "Split Compare · Drag divider to inspect before & after",
    pill1: "01 Bare Shell",
    pill2: "02 AI Laser Scan",
    pill3: "03 Showroom",
    pill1Short: "01 Bare",
    pill2Short: "02 Scan",
    pill3Short: "03 Final",
    pause: "Pause",
    replay: "Replay",
  },
  ja: {
    bareAlt: "スケルトン空室コンクリート実景",
    dragHint: "左右ドラッグで空室と完成イメージを比較",
    status1: "空室引渡し · コンクリート床 · 家具なし",
    status2: "AI 設計・水電レーザースキャン",
    status3: "精装モデルルーム完成 · 全室ゼロ干渉配置",
    manualStatus: "手動比較モード · ラインをドラッグして前後比較",
    pill1: "01 毛坯空室",
    pill2: "02 AI スキャン",
    pill3: "03 完成実景",
    pill1Short: "01 空室",
    pill2Short: "02 走査",
    pill3Short: "03 完成",
    pause: "一時停止",
    replay: "再生",
  },
};

const GUEST_PROJECTS_COPY: Record<
  Lang,
  {
    badge: string;
    title: string;
    desc: string;
    cta: string;
    actionLabel: string;
    reason: string;
  }
> = {
  "zh-Hans": {
    badge: "访客只读模式",
    title: "登录后管理你的专属房屋与 3D 方案",
    desc: "使用知乎账号登录后，即可创建并管理专属房屋与多套 3D 设计方案。",
    cta: "知乎登录",
    actionLabel: "管理我的专属房屋",
    reason: "使用知乎账号登录后，即可创建并管理你的专属房屋与 3D 方案。",
  },
  "zh-Hant": {
    badge: "訪客唯讀模式",
    title: "登入後管理你的專屬房屋與 3D 方案",
    desc: "使用知乎帳號登入後，即可建立並管理專屬房屋與多套 3D 設計方案。",
    cta: "知乎登入",
    actionLabel: "管理我的專屬房屋",
    reason: "使用知乎帳號登入後，即可建立並管理你的專屬房屋與 3D 方案。",
  },
  en: {
    badge: "Guest Read-Only",
    title: "Sign in to manage your homes & 3D plans",
    desc: "Browse official 3D demo showrooms freely. Sign in with your Zhihu account to create private homes and save 3D plans.",
    cta: "Sign In with Zhihu",
    actionLabel: "Manage My Homes",
    reason: "Sign in with your Zhihu account to create and manage your own homes & 3D plans.",
  },
  ja: {
    badge: "ゲスト閲覧モード",
    title: "ログインしてマイホームと 3D プランを管理",
    desc: "公式 3D モデルルームは自由に閲覧できます。知乎アカウントでログインすると、自分専用の住まい作成・保存が可能になります。",
    cta: "知乎でログイン",
    actionLabel: "マイホームを管理",
    reason: "知乎アカウントでログインすると、自分専用の住まいと 3D プランを作成・管理できます。",
  },
};

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

const MASCOT_ROLE_TAG: Record<Lang, string> = {
  "zh-Hans": "刘看山 · AI 家装设计师",
  "zh-Hant": "劉看山 · AI 家裝設計師",
  en: "Kanshan · AI Home Designer",
  ja: "看山 · AI ホームデザイナー",
};

type HeroMetricSpec = {
  testId: string;
  key: keyof HeroKpiStats;
  prefix?: Record<Lang, string>;
  suffix: Record<Lang, string>;
  label: Record<Lang, string>;
};

const FALLBACK_HERO_KPIS: HeroKpiStats = {
  furnishingCount: 41,
  wifi5gCoveragePct: 98,
  regionStandardCount: 5,
  foshanSavingPct: 56,
};

const HERO_METRICS: readonly HeroMetricSpec[] = [
  {
    testId: "hero-kpi-furnishings",
    key: "furnishingCount",
    suffix: { "zh-Hans": " 件", "zh-Hant": " 件", en: " pcs", ja: " 点" },
    label: { "zh-Hans": "全屋含双卫精装", "zh-Hant": "全屋含雙衛精裝", en: "Full Dual-Bath Staging", ja: "2浴室含め全室精装" },
  },
  {
    testId: "hero-kpi-wifi",
    key: "wifi5gCoveragePct",
    suffix: { "zh-Hans": "%", "zh-Hant": "%", en: "%", ja: "%" },
    label: { "zh-Hans": "5GHz Wi-Fi 覆盖", "zh-Hant": "5GHz Wi-Fi 覆蓋", en: "5GHz Wi-Fi Coverage", ja: "5GHz Wi-Fi カバー" },
  },
  {
    testId: "hero-kpi-regions",
    key: "regionStandardCount",
    suffix: { "zh-Hans": " 地", "zh-Hant": " 地", en: " Reg", ja: " 地域" },
    label: { "zh-Hans": "水电与风水引擎", "zh-Hant": "水電與風水引擎", en: "MEP & Fengshui Engine", ja: "水電＆風水エンジン" },
  },
  {
    testId: "hero-kpi-saving",
    key: "foshanSavingPct",
    prefix: { "zh-Hans": "省 ", "zh-Hant": "慳 ", en: "-", ja: "-" },
    suffix: { "zh-Hans": "%", "zh-Hant": "%", en: "%", ja: "%" },
    label: { "zh-Hans": "佛山直采", "zh-Hant": "佛山直採", en: "Foshan Direct", ja: "仏山工場直採" },
  },
];

const MARQUEE_ITEMS: Record<Lang, readonly string[]> = {
  "zh-Hans": [
    "刘看山 AI 伴游",
    "AI 对话式造家",
    "第一人称步行漫游",
    "吊顶立体剖面图解",
    "自由家具尺码测距",
    "5 地水电 X 光透视",
    "传统堪舆×现代人居格局风水",
    "佛山工厂拆单直连",
  ],
  "zh-Hant": [
    "劉看山 AI 伴遊",
    "AI 對話式造家",
    "第一人稱步行漫遊",
    "吊頂立體剖面圖解",
    "自由傢俬尺碼測距",
    "5 地水電 X 光透視",
    "傳統堪輿×現代人居格局風水",
    "佛山工廠拆單直連",
  ],
  en: [
    "Liu Kanshan AI Companion",
    "6-Turn AI Conversational Design",
    "1.62m First-Person Walkthrough",
    "3D Ceiling Cross-Section Diagrams",
    "Custom-Size Furniture Sizer & Clearance",
    "5-Region MEP X-Ray Routing",
    "Spatial Fengshui × Modern Ergonomics",
    "Foshan Factory CNC Direct Sync",
  ],
  ja: [
    "知乎・劉看山 AI コンパニオン",
    "AI対話式3Dホーム設計",
    "1.62m一人称ウォークスルー",
    "天井立体断面ガイド",
    "自由サイズ家具＆通路幅計測",
    "5地域MEP水電X-Ray透視",
    "伝統風水×現代人間工学診断",
    "仏山工場CNC板取り直結",
  ],
};

type WorkflowStepSpec = {
  num: string;
  tag: Record<Lang, string>;
  title: Record<Lang, string>;
  desc: Record<Lang, string>;
  prompt: Record<Lang, string>;
  metric: Record<Lang, string>;
};

const WORKFLOW_STEPS: readonly WorkflowStepSpec[] = [
  {
    num: "01",
    tag: { "zh-Hans": "识图建房", "zh-Hant": "識圖建房", en: "Bare Shell", ja: "空室読取" },
    title: { "zh-Hans": "毛坯空房", "zh-Hant": "毛坯空房", en: "Bare Shell Plan", ja: "毛坯スケルトン" },
    desc: {
      "zh-Hans": "导入 PDF/CAD 户型或 HDB 标准模板，秒级还原墙体、门窗与真实净高",
      "zh-Hant": "匯入 PDF/CAD 戶型或 HDB 標準範本，秒級還原牆體、門窗與真實淨高",
      en: "Import PDF/CAD or pick HDB/Condo presets to reconstruct exact walls & doors",
      ja: "PDF/CAD図面やHDBテンプレートから壁・開口部・天井高を瞬時に3D化",
    },
    prompt: {
      "zh-Hans": "「这是我家 95㎡ 登加四房毛坯户型，帮我规划三代同堂方案」",
      "zh-Hant": "「呢間係我家 95㎡ 登加四房毛坯戶型，幫我規劃三代同堂方案」",
      en: "\"Here's my 95m² Tengah 4-Room bare shell — plan a multi-gen family layout\"",
      ja: "「95㎡の4-Room空室です。三世代家族向けのプランを作ってください」",
    },
    metric: { "zh-Hans": "0 穿模精准墙体 · 6 房间自动分区", "zh-Hant": "0 穿模精準牆體 · 6 房間自動分區", en: "Zero-clip walls · 6 auto-zoned rooms", ja: "高精度3D壁面・6部屋自動ゾーニング" },
  },
  {
    num: "02",
    tag: { "zh-Hans": "硬装打底", "zh-Hant": "硬裝打底", en: "Hard Decor", ja: "内装・天井" },
    title: { "zh-Hans": "硬装吊顶", "zh-Hant": "硬裝吊頂", en: "Ceiling & Surfaces", ja: "天井・床仕上げ" },
    desc: {
      "zh-Hans": "双眼皮/悬浮吊顶剖面、柔光大砖通铺、3000K 洗墙灯带一次成型",
      "zh-Hant": "雙眼皮/懸浮吊頂剖面、柔光大磚通鋪、3000K 洗牆燈帶一次成型",
      en: "Layered cove ceilings, seamless large-format tiling & 3000K architectural lighting",
      ja: "折上げ・間接照明天井、大判タイル通張り、3000K照明をワンクリック生成",
    },
    prompt: {
      "zh-Hans": "「全屋走原木奶油风，客厅做悬浮吊顶加 3000K 暖光洗墙」",
      "zh-Hant": "「全屋走原木奶油風，客廳做懸浮吊頂加 3000K 暖光洗牆」",
      en: "\"Apply Cream Oak theme with floating cove ceiling & 3000K ambient wash\"",
      ja: "「クリームオーク調にして、リビングに間接照明付き浮遊天井を入れて」",
    },
    metric: { "zh-Hans": "真实 3D 吊顶立体剖面 · 抬头可见", "zh-Hant": "真實 3D 吊頂立體剖面 · 抬頭可見", en: "True 3D ceiling geometry visible on walk", ja: "一人称視点で見上げられる実天井構造" },
  },
  {
    num: "03",
    tag: { "zh-Hans": "全屋落地", "zh-Hant": "全屋落地", en: "Furnishing", ja: "家具・収納" },
    title: { "zh-Hans": "双卫厨房软装", "zh-Hant": "雙衛廚房軟裝", en: "Kitchen, Bath & Furniture", ja: "水回り＆全室家具" },
    desc: {
      "zh-Hans": "39 件全屋家具与厨卫定制柜零穿模摆位，支持实时拖拉自定义家具尺码测距",
      "zh-Hant": "39 件全屋傢俬與廚衛訂造櫃零穿模擺位，支援即時拖拉自訂傢俬尺碼測距",
      en: "39 zero-clip fixtures & custom cabinetry with interactive live clearance sizing",
      ja: "39点の家具と造作収納をゼロ干渉配置、リアルタイム通路幅＆サイズ計測",
    },
    prompt: {
      "zh-Hans": "「餐桌换成 1.8m 岩板桌，帮我测下四向过道和双卫干湿分离」",
      "zh-Hant": "「餐枱換成 1.8m 岩板枱，幫我測下四向過道同雙衛乾濕分離」",
      en: "\"Swap to a 1.8m sintered-stone dining table and verify 4-way walkway clearance\"",
      ja: "「1.8mダイニングテーブルに変更して、4方向の動線と浴室配置を確認して」",
    },
    metric: { "zh-Hans": "尺码适配 100 分 · 过道净距 ≥ 85cm", "zh-Hant": "尺碼適配 100 分 · 過道淨距 ≥ 85cm", en: "100/100 Fit Score · ≥85cm clearance", ja: "サイズ適合100点・通路幅85cm以上" },
  },
  {
    num: "04",
    tag: { "zh-Hans": "工程体检", "zh-Hant": "工程體檢", en: "MEP & Audit", ja: "設備・風水" },
    title: { "zh-Hans": "水电风水", "zh-Hant": "水電風水", en: "MEP X-Ray & Fengshui", ja: "水電X-Ray＆風水" },
    desc: {
      "zh-Hans": "一键切换水走顶/电走地 5 地规范 3D X 光透视 + 11 条格局风水与知乎原话避坑",
      "zh-Hant": "一鍵切換水走頂/電走地 5 地規範 3D X 光透視 + 11 條格局風水與知乎原話避坑",
      en: "Toggle 5-region 3D MEP X-Ray routing + 11 spatial Fengshui & Zhihu verbatim checks",
      ja: "5地域対応3D配管X-Ray透視＋11項目の空間風水＆知乎体験談リスク照合",
    },
    prompt: {
      "zh-Hans": "「打开新加坡 PUB/EMA 水电透视，顺便检查穿堂煞和床头格局」",
      "zh-Hant": "「打開新加坡 PUB/EMA 水電透視，順便檢查穿堂煞同床頭格局」",
      en: "\"Enable SG PUB/EMA 3D MEP X-Ray and audit cross-draft & headboard Fengshui\"",
      ja: "「SG規格の3D水電X-Rayを開いて、動線・ベッド配置の風水診断を実行して」",
    },
    metric: { "zh-Hans": "5 地水电规范 + 11 条格局风水实时核验", "zh-Hant": "5 地水電規範 + 11 條格局風水即時核驗", en: "5-Region MEP + 11 Fengshui rules live", ja: "5地域MEP規格＋11風水ルール検証" },
  },
  {
    num: "05",
    tag: { "zh-Hans": "直采交付", "zh-Hant": "直採交付", en: "Factory Loop", ja: "工場直結" },
    title: { "zh-Hans": "佛山工厂闭环", "zh-Hant": "佛山工廠閉環", en: "Foshan Factory Loop", ja: "仏山工場ワンストップ" },
    desc: {
      "zh-Hans": "确定性引擎输出 6 联施工图、1220×2440 CNC 套料单与 9% GST 到岸总价直发佛山",
      "zh-Hant": "確定性引擎輸出 6 聯施工圖、1220×2440 CNC 套料單與 9% GST 到岸總價直發佛山",
      en: "Deterministic 6-sheet CAD pack, 1220×2440 CNC nesting & landed quote sent straight to Foshan",
      ja: "6面施工図・1220×2440 CNC板取り・到着総額を確定計算し仏山工場へ直送",
    },
    prompt: {
      "zh-Hans": "「生成佛山工厂中文生产单与本地总包对比核价，算清含海运到岸价」",
      "zh-Hant": "「生成佛山工廠中文生產單與本地總包對比核價，計清含海運到岸價」",
      en: "\"Export Chinese CNC production sheets & compare Foshan direct landed cost vs local\"",
      ja: "「仏山工場向け生産指示書と現地相場比較・海上輸送込の到着価格を出力して」",
    },
    metric: { "zh-Hans": "确定性核价 · 40HQ 拼柜透明省 35%+", "zh-Hant": "確定性核價 · 40HQ 拼櫃透明慳 35%+", en: "Deterministic math · Save 35%+ direct", ja: "確定積算・工場直結で35%以上節約" },
  },
  {
    num: "06",
    tag: { "zh-Hans": "全屋实景", "zh-Hant": "全屋實景", en: "H3 Tour", ja: "H3全室動画" },
    title: { "zh-Hans": "全屋实景漫游视频", "zh-Hant": "全屋實景漫遊影片", en: "Whole-House AI Video", ja: "全室AI実景動画" },
    desc: {
      "zh-Hans": "开源 MiniMax-H3-Image 写实图 + MiniMax-H3 FL2VA 首尾帧无缝串联（一镜到底）全屋漫游视频与空间章节",
      "zh-Hant": "開源 MiniMax-H3-Image 寫實圖 + MiniMax-H3 FL2VA 首尾幀無縫串聯（一鏡到底）全屋漫遊影片與空間章節",
      en: "Open-source MiniMax-H3-Image photoreal still + MiniMax-H3 FL2VA seamless first-last-frame whole-house video with chapters",
      ja: "オープンソース MiniMax-H3-Image 実写 ＋ MiniMax-H3 FL2VA 首尾フレーム無縫連結 全室ウォーク動画＆チャプター",
    },
    prompt: {
      "zh-Hans": "「用 MiniMax-H3-Image 渲电影实景图，再以首尾帧无缝串联生成一整套全屋实景漫游视频」",
      "zh-Hant": "「用 MiniMax-H3-Image 渲電影實景圖，再以首尾幀無縫串聯生成一整套全屋實景漫遊影片」",
      en: "\"Render a MiniMax-H3-Image photoreal still & chain the whole home via FL2VA first-last-frame into one seamless video\"",
      ja: "「MiniMax-H3-Image で実写化し、FL2VA首尾フレーム連結で全室一鏡通しの実景動画を生成して」",
    },
    metric: { "zh-Hans": "FL2VA 首尾帧一镜到底 · 空间章节秒切", "zh-Hant": "FL2VA 首尾幀一鏡到底 · 空間章節秒切", en: "FL2VA first-last chain · Clickable chapters", ja: "FL2VA首尾無縫連結 · 空間チャプター切替" },
  },
];

const WORKFLOW_COPY = {
  eyebrow: {
    "zh-Hans": "6 轮对话式造家全链路",
    "zh-Hant": "6 輪對話式造家全鏈路",
    en: "6-Turn Conversational Build Pipeline",
    ja: "6ターン対話式ホーム構築フロー",
  },
  title: {
    "zh-Hans": "从毛坯空房到佛山工厂直采，每一步 3D 所见即所得",
    "zh-Hant": "從毛坯空房到佛山工廠直採，每一步 3D 所見即所得",
    en: "From Bare Shell to Foshan Factory Direct — Live 3D at Every Turn",
    ja: "空室から仏山工場直結まで、すべての工程を3Dでリアルタイム確認",
  },
  lead: {
    "zh-Hans": "点击任意阶段预览业主与看山 AI 的协作节点，或直接进入 30 秒互动演练观看完整变化。",
    "zh-Hant": "點擊任意階段預覽業主與看山 AI 的協作節點，或直接進入 30 秒互動演練觀看完整變化。",
    en: "Click any stage to preview how homeowners & Kanshan AI collaborate, or launch the live 30s guided demo.",
    ja: "各ステップをクリックしてAI対話の流れを確認、または30秒ライブデモで実演を体験。",
  },
  cta: {
    "zh-Hans": "立即在 3D 演练中查看",
    "zh-Hant": "立即在 3D 演練中查看",
    en: "Watch Live in 3D Demo",
    ja: "3Dデモで実演を見る",
  },
} satisfies Record<string, Record<Lang, string>>;

const latestPlan = (h: HomeSummary) => [...h.plans].sort((a, b) => b.updatedAt - a.updatedAt)[0] as PlanSummary | undefined;
const planTitle = (h: HomeSummary, p: PlanSummary, t: Translate) => p.title || `${t("plan")} ${h.plans.indexOf(p) + 1}`;
const homeName = (h: HomeSummary, lang: Lang, t: Translate) => displayHomeName(h.name, h.planName, lang, t("untitledHome"));
const homeLink = (h: HomeSummary, p?: PlanSummary) => `/h/${h.id}${p ? `?plan=${p.id}` : ""}`;

type ShowroomCardSpec = {
  id: string;
  image: string;
  titleKey: "sr1Title" | "sr2Title" | "sr3Title";
  tagKey: "sr1Tag" | "sr2Tag" | "sr3Tag";
  metaKey: "sr1Meta" | "sr2Meta" | "sr3Meta";
  floorplanId: string;
  market: string;
  starterStyle: string;
  occupants: "couple" | "family" | "solo";
};

const SHOWROOMS: readonly ShowroomCardSpec[] = [
  {
    id: "cream-living",
    image: "/showcase/showroom-cream.jpg",
    titleKey: "sr1Title",
    tagKey: "sr1Tag",
    metaKey: "sr1Meta",
    floorplanId: "sg-hdb-4rm",
    market: "SG",
    starterStyle: "japandi",
    occupants: "family",
  },
  {
    id: "minimal-kitchen",
    image: "/showcase/showroom-kitchen.jpg",
    titleKey: "sr2Title",
    tagKey: "sr2Tag",
    metaKey: "sr2Meta",
    floorplanId: "sg-hdb-5rm",
    market: "SG",
    starterStyle: "modern",
    occupants: "couple",
  },
  {
    id: "french-bedroom",
    image: "/showcase/showroom-bedroom.jpg",
    titleKey: "sr3Title",
    tagKey: "sr3Tag",
    metaKey: "sr3Meta",
    floorplanId: "sg-condo-2br",
    market: "SG",
    starterStyle: "classic",
    occupants: "couple",
  },
];

const CAPABILITIES: readonly {
  icon: IconName;
  titleKey: "cap1Title" | "cap2Title" | "cap3Title" | "cap4Title" | "cap5Title" | "cap6Title";
  descKey: "cap1Desc" | "cap2Desc" | "cap3Desc" | "cap4Desc" | "cap5Desc" | "cap6Desc";
}[] = [
  { icon: "plan", titleKey: "cap1Title", descKey: "cap1Desc" },
  { icon: "layers", titleKey: "cap2Title", descKey: "cap2Desc" },
  { icon: "cabinet", titleKey: "cap3Title", descKey: "cap3Desc" },
  { icon: "sun", titleKey: "cap4Title", descKey: "cap4Desc" },
  { icon: "bolt", titleKey: "cap5Title", descKey: "cap5Desc" },
  { icon: "download", titleKey: "cap6Title", descKey: "cap6Desc" },
];

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

export default function HomesPage({ heroKpis }: { heroKpis?: HeroKpiStats } = {}) {
  const kpis = heroKpis ?? FALLBACK_HERO_KPIS;
  const [lang, setLang, t] = useLang();
  const { user, openAuthModal, requireAuth, handleAuthRequired } = useAuth();
  const { confirm: askConfirm, prompt: askPrompt, dialog: actionDialog } = useActionDialog(t);
  const [homes, setHomes] = useState<HomeSummary[] | null>(null);
  const [cloning, setCloning] = useState<string | null>(null);
  const [launching, setLaunching] = useState<string | null>(null);
  const [error, setError] = useState("");
  const reducedMotion = useReducedMotion();

  // Hero 3-Stage Bare Shell -> Laser Scan -> Final Showroom state + 3D tilt
  const [heroStage, setHeroStage] = useState<HeroRevealStage>(1);
  const [heroPaused, setHeroPaused] = useState(false);
  const [heroManual, setHeroManual] = useState(false);
  const [scanPct, setScanPct] = useState(0);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });
  const [navOverDark, setNavOverDark] = useState(true);
  const darkBandRef = useRef<HTMLDivElement | null>(null);
  const scrollBarRef = useRef<HTMLSpanElement | null>(null);

  const heroFrameRef = useRef<HTMLDivElement | null>(null);
  const heroElapsedRef = useRef(0);
  const heroStageRef = useRef<HeroRevealStage>(1);
  const heroLastScanPctRef = useRef(0);
  const heroDraggingRef = useRef(false);

  // Interactive 5-step conversational workflow highlight
  const [activeStep, setActiveStep] = useState(0);
  const [workflowPaused, setWorkflowPaused] = useState(false);

  // Scroll-reveal section hooks
  const workflowReveal = useScrollReveal<HTMLElement>();
  const showroomReveal = useScrollReveal<HTMLElement>();
  const capsReveal = useScrollReveal<HTMLElement>();

  function applyHeroRevealVars(pct: number, revealOpacity: number, laserOpacity: number) {
    const el = heroFrameRef.current;
    if (!el) return;
    el.style.setProperty("--reveal-pct", `${pct.toFixed(2)}%`);
    el.style.setProperty("--reveal-opacity", revealOpacity.toFixed(3));
    el.style.setProperty("--laser-opacity", laserOpacity.toFixed(3));
  }

  function jumpToHeroStage(stage: HeroRevealStage) {
    setHeroManual(false);
    setHeroPaused(true);
    heroStageRef.current = stage;
    setHeroStage(stage);
    if (stage === 1) {
      heroElapsedRef.current = 0;
      heroLastScanPctRef.current = 0;
      setScanPct(0);
      applyHeroRevealVars(0, 1, 0);
    } else if (stage === 2) {
      heroElapsedRef.current = HERO_STAGE1_END_MS + (HERO_STAGE2_END_MS - HERO_STAGE1_END_MS) * 0.52;
      heroLastScanPctRef.current = 52;
      setScanPct(52);
      applyHeroRevealVars(52, 1, 1);
    } else {
      heroElapsedRef.current = HERO_STAGE2_END_MS + 600;
      heroLastScanPctRef.current = 100;
      setScanPct(100);
      applyHeroRevealVars(100, 1, 0);
    }
  }

  function toggleHeroPlayback() {
    if (!heroPaused && !heroManual) {
      setHeroPaused(true);
      return;
    }
    setHeroManual(false);
    heroElapsedRef.current = 0;
    heroStageRef.current = 1;
    heroLastScanPctRef.current = 0;
    setHeroStage(1);
    setScanPct(0);
    applyHeroRevealVars(0, 1, 0);
    setHeroPaused(false);
  }

  function cycleHeroStageFromMascot() {
    const next: HeroRevealStage = heroStage === 1 ? 2 : heroStage === 2 ? 3 : 1;
    jumpToHeroStage(next);
  }

  // Respect prefers-reduced-motion: default cleanly to 100% finished showroom while keeping controls interactive
  useEffect(() => {
    if (!reducedMotion) return;
    setHeroManual(false);
    setHeroPaused(true);
    heroStageRef.current = 3;
    heroElapsedRef.current = HERO_STAGE2_END_MS + 600;
    heroLastScanPctRef.current = 100;
    setHeroStage(3);
    setScanPct(100);
    applyHeroRevealVars(100, 1, 0);
  }, [reducedMotion]);

  // Silky 60fps requestAnimationFrame choreography (10.5s cycle: Bare Shell -> Laser Scan -> Final Showroom -> Soft Crossfade)
  useEffect(() => {
    if (reducedMotion || heroPaused || heroManual) return;
    let raf = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(80, Math.max(0, now - lastTs));
      lastTs = now;
      const elapsed = (heroElapsedRef.current + dt) % HERO_CYCLE_MS;
      heroElapsedRef.current = elapsed;

      let pct = 0;
      let revealOpacity = 1;
      let laserOpacity = 0;
      let nextStage: HeroRevealStage = 1;

      if (elapsed < HERO_STAGE1_END_MS) {
        nextStage = 1;
        pct = 0;
        revealOpacity = 1;
        laserOpacity = 0;
      } else if (elapsed < HERO_STAGE2_END_MS) {
        nextStage = 2;
        const p = (elapsed - HERO_STAGE1_END_MS) / (HERO_STAGE2_END_MS - HERO_STAGE1_END_MS);
        pct = easeInOutCubic(p) * 100;
        revealOpacity = 1;
        laserOpacity = p < 0.06 ? p / 0.06 : p > 0.92 ? Math.max(0, (1 - p) / 0.08) : 1;
      } else if (elapsed < HERO_STAGE3_HOLD_END_MS) {
        nextStage = 3;
        pct = 100;
        revealOpacity = 1;
        laserOpacity = 0;
      } else {
        nextStage = 3;
        const fadeP = (elapsed - HERO_STAGE3_HOLD_END_MS) / (HERO_CYCLE_MS - HERO_STAGE3_HOLD_END_MS);
        pct = 100;
        revealOpacity = 1 - easeInOutCubic(fadeP);
        laserOpacity = 0;
      }

      applyHeroRevealVars(pct, revealOpacity, laserOpacity);

      if (nextStage !== heroStageRef.current) {
        heroStageRef.current = nextStage;
        setHeroStage(nextStage);
      }

      const rounded = Math.round(pct);
      if (nextStage === 2 && Math.abs(rounded - heroLastScanPctRef.current) >= 2) {
        heroLastScanPctRef.current = rounded;
        setScanPct(rounded);
      } else if (nextStage !== 2 && heroLastScanPctRef.current !== (nextStage === 1 ? 0 : 100)) {
        heroLastScanPctRef.current = nextStage === 1 ? 0 : 100;
        setScanPct(heroLastScanPctRef.current);
      }

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [reducedMotion, heroPaused, heroManual]);

  // Smooth dark-glass -> light-glass navbar transition + 60fps GPU-only 2px top scroll progress bar
  useEffect(() => {
    let raf = 0;
    const updateScroll = () => {
      raf = 0;
      const el = darkBandRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        setNavOverDark(rect.bottom > 64);
      }
      const bar = scrollBarRef.current;
      if (bar) {
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const pct = Math.max(0, Math.min(1, window.scrollY / maxScroll));
        bar.style.transform = `scaleX(${pct.toFixed(4)})`;
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(updateScroll);
    };
    updateScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  function handleMagneticMove(e: ReactPointerEvent<HTMLButtonElement>) {
    if (reducedMotion || e.pointerType === "touch") return;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = ((e.clientX - rect.left) / rect.width - 0.5) * 9;
    const dy = ((e.clientY - rect.top) / rect.height - 0.5) * 6;
    el.style.setProperty("--mag-x", `${dx.toFixed(2)}px`);
    el.style.setProperty("--mag-y", `${dy.toFixed(2)}px`);
  }

  function handleMagneticLeave(e: ReactPointerEvent<HTMLButtonElement>) {
    const el = e.currentTarget;
    el.style.setProperty("--mag-x", "0px");
    el.style.setProperty("--mag-y", "0px");
  }

  // Auto-cycling active step in the 5-step workflow strip
  useEffect(() => {
    if (reducedMotion || workflowPaused) return;
    const id = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % WORKFLOW_STEPS.length);
    }, 2800);
    return () => window.clearInterval(id);
  }, [reducedMotion, workflowPaused]);

  function updateManualSplitFromClientX(clientX: number, target: HTMLDivElement) {
    const rect = target.getBoundingClientRect();
    if (!rect.width) return;
    const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const rounded = Math.round(pct);
    const nextStage: HeroRevealStage = pct <= 4 ? 1 : pct >= 96 ? 3 : 2;
    applyHeroRevealVars(pct, 1, pct > 1 && pct < 99 ? 1 : 0);
    if (nextStage !== heroStageRef.current) {
      heroStageRef.current = nextStage;
      setHeroStage(nextStage);
    }
    if (rounded !== heroLastScanPctRef.current) {
      heroLastScanPctRef.current = rounded;
      setScanPct(rounded);
    }
  }

  function handleStagePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if ((e.target as HTMLElement | null)?.closest(".kh-stage-controls")) return;
    heroDraggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setTilt({ rx: 0, ry: 0 });
    setHeroManual(true);
    setHeroPaused(true);
    updateManualSplitFromClientX(e.clientX, e.currentTarget);
  }

  function handleStagePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (heroDraggingRef.current) {
      updateManualSplitFromClientX(e.clientX, e.currentTarget);
      return;
    }
    if (reducedMotion || e.pointerType === "touch") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-ny * 5.5).toFixed(2)),
      ry: Number((nx * 5.5).toFixed(2)),
    });
  }

  function handleStagePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!heroDraggingRef.current) return;
    heroDraggingRef.current = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  }

  function handleStagePointerLeave() {
    if (!heroDraggingRef.current) {
      setTilt({ rx: 0, ry: 0 });
    }
  }

  async function reloadHomes() {
    const r = await fetch("/api/homes", { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    setHomes((await r.json()).homes);
  }

  function openNewHome(e?: { preventDefault: () => void }, _label?: string) {
    // /homes/new now supports zero-friction guest preview & selection, prompting in-place Zhihu OAuth only on submit/import.
    if (e) return;
    location.href = "/homes/new";
  }

  useEffect(() => {
    (async () => {
      const params = new URLSearchParams(location.search);
      // Legacy link /?d=<design> redirects straight to its home Studio
      const legacy = params.get("d");
      if (legacy) {
        const r = await fetch(`/api/designs/${legacy}`);
        if (r.ok) {
          const { design } = await r.json();
          if (design.homeId) return location.replace(`/h/${design.homeId}?plan=${design.id}`);
        }
      }
      // Direct guided demo link /?demo=1 launches the 8-step read-only live 3D Studio walkthrough
      if (params.get("demo") === "1") {
        setLaunching("guided-demo");
        const r = await fetch("/api/homes", { cache: "no-store" });
        if (r.ok) {
          const list = ((await r.json()).homes ?? []) as HomeSummary[];
          setHomes(list);
          const existingDemo =
            list.find((h) => h.isDemo && h.market === "SG") ??
            list.find((h) => h.isDemo) ??
            list[0];
          if (existingDemo) {
            location.replace(appendDemoQuery(homeLink(existingDemo, latestPlan(existingDemo))));
            return;
          }
        }
        setLaunching(null);
      }
      await reloadHomes();
    })().catch((e) => setError(String(e)));
  }, []);

  useEffect(() => {
    if (user?.id) {
      void reloadHomes().catch(() => {});
    }
  }, [user?.id]);

  async function rename(h: HomeSummary) {
    await requireAuth({
      actionLabel: t("renameHome"),
      reason: "请先登录后再重命名房屋。",
      onAuthed: async () => {
        const name = await askPrompt(t("namePrompt"), homeName(h, lang, t));
        if (name === null) return;
        const r = await fetch(`/api/homes/${h.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        const j = await r.json().catch(() => ({}));
        if (
          handleAuthRequired(r, j, {
            actionLabel: t("renameHome"),
            onAuthed: () => {
              void rename(h);
            },
          })
        ) {
          return;
        }
        if (r.ok) {
          const next = j as HomeSummary;
          setHomes((list) => list?.map((x) => (x.id === h.id ? next : x)) ?? null);
        }
      },
    });
  }

  async function remove(h: HomeSummary) {
    await requireAuth({
      actionLabel: t("deleteHome"),
      reason: "请先登录后再删除房屋。",
      onAuthed: async () => {
        if (!(await askConfirm(t("confirmDeleteHome"), { danger: true }))) return;
        const r = await fetch(`/api/homes/${h.id}`, { method: "DELETE" });
        const j = await r.json().catch(() => ({}));
        if (
          handleAuthRequired(r, j, {
            actionLabel: t("deleteHome"),
            onAuthed: () => {
              void remove(h);
            },
          })
        ) {
          return;
        }
        if (r.ok) setHomes((list) => list?.filter((x) => x.id !== h.id) ?? null);
      },
    });
  }

  async function cloneDemo(h: HomeSummary) {
    if (cloning) return;
    await requireAuth({
      actionLabel: "复制示范屋为我的房屋",
      reason: "请先使用知乎账号登录后，再复制官方示范屋到个人空间进行自由编辑。",
      homeId: h.isDemo ? h.id : undefined,
      onAuthed: async (_u, meta) => {
        if (meta?.homeId) {
          location.href = `/h/${meta.homeId}${meta.designId ? `?plan=${meta.designId}` : ""}`;
          return;
        }
        setCloning(h.id);
        try {
          const r = await fetch(`/api/homes/${h.id}/clone`, { method: "POST" });
          const j = await r.json().catch(() => ({}));
          if (
            handleAuthRequired(r, j, {
              actionLabel: "复制示范屋为我的房屋",
              homeId: h.isDemo ? h.id : undefined,
              onAuthed: () => {
                void cloneDemo(h);
              },
            })
          ) {
            setCloning(null);
            return;
          }
          if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
          location.href = `/h/${j.home.id}?plan=${j.design.id}`;
        } catch (e) {
          setError((e as Error).message);
          setCloning(null);
        }
      },
    });
  }

  async function launchShowroom(spec: ShowroomCardSpec, opts?: { demo?: boolean; launchKey?: string }) {
    if (launching) return;
    await requireAuth({
      actionLabel: `创建样板间：${t(spec.titleKey)}`,
      reason: "请先使用知乎账号登录后，再基于样板间创建你的可编辑 3D 方案。",
      onAuthed: async () => {
        setLaunching(opts?.launchKey ?? spec.id);
        setError("");
        try {
          const createRes = await fetch("/api/homes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: t(spec.titleKey),
              market: spec.market,
              lang,
              floorplanId: spec.floorplanId,
            }),
          });
          const created = await createRes.json().catch(() => ({}));
          if (
            handleAuthRequired(createRes, created, {
              actionLabel: "创建新样板间方案",
              onAuthed: () => {
                void launchShowroom(spec, opts);
              },
            })
          ) {
            setLaunching(null);
            return;
          }
          if (!createRes.ok) throw new Error(created.error ?? `HTTP ${createRes.status}`);

          const starterRes = await fetch(`/api/homes/${created.home.id}/starter`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              style: spec.starterStyle,
              occupants: spec.occupants,
              lang,
            }),
          });
          const baseUrl = starterRes.ok
            ? `/h/${created.home.id}?plan=${(await starterRes.json()).design.id}`
            : `/h/${created.home.id}?plan=${created.design.id}`;
          location.href = opts?.demo ? appendDemoQuery(baseUrl) : baseUrl;
        } catch (e) {
          setError((e as Error).message);
          setLaunching(null);
        }
      },
    });
  }

  async function fetchOrBootstrapDemoHome(): Promise<HomeSummary | null> {
    const demoRes = await fetch("/api/homes/demo", { cache: "no-store" });
    if (demoRes.ok) {
      const payload = (await demoRes.json()) as { home?: HomeSummary };
      if (payload.home) {
        setHomes((prev) => (prev && prev.some((h) => h.id === payload.home!.id) ? prev : [...(prev ?? []), payload.home!]));
        return payload.home;
      }
    }
    return null;
  }

  async function openHeroDemo() {
    if (launching) return;
    setLaunching("hero-demo");
    setError("");
    try {
      let list = homes;
      if (list === null) {
        const r = await fetch("/api/homes", { cache: "no-store" });
        if (r.ok) {
          list = (await r.json()).homes as HomeSummary[];
          setHomes(list);
        }
      }
      const existingDemo = list?.find((h) => h.isDemo) ?? list?.[0];
      if (existingDemo) {
        location.href = homeLink(existingDemo, latestPlan(existingDemo));
        return;
      }
      const bootstrapped = await fetchOrBootstrapDemoHome();
      if (bootstrapped) {
        location.href = homeLink(bootstrapped, latestPlan(bootstrapped));
        return;
      }
      setError(
        lang === "en"
          ? "Official 3D demo home is temporarily unavailable. Please try again."
          : lang === "ja"
            ? "公式3Dモデルルームを一時的に読み込めませんでした。再度お試しください。"
            : "官方 3D 示范屋暂不可用，请稍后重试。",
      );
      setLaunching(null);
    } catch (e) {
      setError((e as Error).message);
      setLaunching(null);
    }
  }

  // Demo Mode: one-click entry into the live 5-turn read-only guided interactive Studio walkthrough
  async function openGuidedDemo() {
    if (launching) return;
    setLaunching("guided-demo");
    setError("");
    try {
      let list = homes;
      if (list === null) {
        const r = await fetch("/api/homes", { cache: "no-store" });
        if (r.ok) {
          list = (await r.json()).homes as HomeSummary[];
          setHomes(list);
        }
      }
      const existingDemo = list?.find((h) => h.isDemo) ?? list?.[0];
      if (existingDemo) {
        location.href = appendDemoQuery(homeLink(existingDemo, latestPlan(existingDemo)));
        return;
      }
      const bootstrapped = await fetchOrBootstrapDemoHome();
      if (bootstrapped) {
        location.href = appendDemoQuery(homeLink(bootstrapped, latestPlan(bootstrapped)));
        return;
      }
      setError(
        lang === "en"
          ? "Official 3D demo walkthrough is temporarily unavailable. Please try again."
          : lang === "ja"
            ? "公式3Dガイドツアーを一時的に読み込めませんでした。再度お試しください。"
            : "官方 3D 演示导览暂不可用，请稍后重试。",
      );
      setLaunching(null);
    } catch (e) {
      setError((e as Error).message);
      setLaunching(null);
    }
  }

  const recent = useMemo(
    () =>
      (homes ?? [])
        .flatMap((h) => h.plans.map((p) => ({ h, p })))
        .filter(({ p }) => p.items || p.messages)
        .sort((a, b) => b.p.updatedAt - a.p.updatedAt)
        .slice(0, 6),
    [homes],
  );

  const cinemaCopy = HERO_CINEMA_COPY[lang];
  const ossCopy = OSS_COPY[lang];
  const quickHookCopy = HERO_QUICK_HOOK_COPY[lang];
  const stageCopy = HERO_STAGE_COPY[lang];
  const stageSpeeches = HERO_STAGE_SPEECHES[lang];
  const guestProjectsCopy = GUEST_PROJECTS_COPY[lang];
  const marqueeList = MARQUEE_ITEMS[lang];
  const currentWfStep = WORKFLOW_STEPS[activeStep] ?? WORKFLOW_STEPS[0];
  const heroMascotAction = HERO_STAGE_MASCOT_ACTION[heroStage];
  const heroMascotHover = HERO_STAGE_MASCOT_HOVER[heroStage];
  const heroStatusText = heroManual
    ? `${stageCopy.manualStatus} · ${scanPct}%`
    : heroStage === 1
      ? cinemaCopy.floatingTopLeft
      : heroStage === 2
        ? cinemaCopy.floatingTopLeft
        : stageCopy.status3;
  const heroStatusTone = heroStage === 1 ? "warn" : heroStage === 2 ? "cyan" : "ok";

  return (
    <div className="kh-page">
      {actionDialog}

      {/* Sleek 2px GPU-accelerated glowing Zhihu-Blue reading/scroll progress bar */}
      <div className="kh-scroll-progress-track" aria-hidden="true">
        <span ref={scrollBarRef} className="kh-scroll-progress-bar" data-testid="home-scroll-progress" />
      </div>

      {/* Floating Translucent Glass Navbar (Midnight Glass over Cinema Hero -> Frosted White over Gallery) */}
      <header className={`kh-nav kh-nav-cinema${navOverDark ? " is-dark-glass" : " is-light-glass"}`}>
        <div className="kh-nav-inner">
          <div className="kh-nav-left">
            <div className="kh-brand-wrap">
              <Brand label={t("title")} size={34} animated />
              <a className="kh-brand-name" href="/">
                <b>{t("title")}</b>
              </a>
            </div>
            <nav className="kh-nav-links" aria-label="Primary">
              <a href="#bento">{lang === "en" ? "Engine" : lang === "ja" ? "空間エンジン" : "黑科技"}</a>
              <a href="#showroom">{t("navShowroom")}</a>
              <a href="#projects">{t("navMyProjects")}</a>
              <a href="/e/sg-tengah-a" target="_blank" rel="noreferrer">
                {t("navGroupBuy")}
              </a>
              <a href="/factory">{t("navFactory")}</a>
              <a href="/help">{t("navHelp")}</a>
              <a href={OPEN_SOURCE_PAGE_PATH} data-testid="nav-open-source-link">
                {ossCopy.creditsNavLabel}
              </a>
            </nav>
          </div>

          <div className="kh-nav-right">
            <a
              className="kh-nav-oss-pill"
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="nav-github-oss-link"
              title={ossCopy.navTitle}
              aria-label={ossCopy.navTitle}
            >
              <GitHubIcon size={14} className="kh-nav-oss-icon" />
              <span className="kh-nav-oss-label">{ossCopy.navLabel}</span>
            </a>
            <LangSwitch lang={lang} onChange={setLang} />
            <AccountMenu
              loginMode="link"
              onAfterLogout={async () => {
                setHomes(null);
                await reloadHomes().catch((e) => setError(String(e)));
              }}
            />
            <a className="btn-pill primary small kh-nav-cta" href="/homes/new">
              <Icon name="plus" size={14} />
              <span>{t("navNewProject")}</span>
            </a>
          </div>
        </div>
      </header>

      <main className="kh-main">
        {error && (
          <div className="kh-container">
            <p className="kh-error-banner" role="alert">
              {error}
            </p>
          </div>
        )}

        {/* Dark Flagship Cinema Wrapper (Midnight Hero + Luminous Marquee + Interactive Spotlight Bento) */}
        <div ref={darkBandRef} className="kh-cinema-zone">
          {/* Section 1: Showstopping Midnight Spatial Cinema Hero */}
          <section className="kh-hero-band kh-hero-enhanced kh-hero-cinema">
            {/* 60fps Spatial Blueprint Perspective Grid & Bokeh Particle Canvas + Volumetric Aurora */}
            <div className="kh-hero-backdrop" aria-hidden="true">
              <HeroSpatialCanvas reducedMotion={reducedMotion} />
              <span className="kh-hero-aurora kh-aurora-1" />
              <span className="kh-hero-aurora kh-aurora-2" />
              <span className="kh-hero-aurora kh-aurora-3" />
              <span className="kh-hero-scanline" />
            </div>

            <div className="kh-container kh-hero-grid">
              {/* Left Column: Decluttered Flagship Display Copy, 2 Magnetic CTAs & Live Glass Stats */}
              <div className="kh-hero-copy">
                <div className="kh-eyebrow-row kh-stagger kh-stagger-1">
                  <span className="kh-eyebrow-pill kh-eyebrow-cinema">
                    <KanshanLogo size={18} variant="badge" className="kh-eyebrow-logo" />
                    <span className="kh-eyebrow-text">{cinemaCopy.eyebrow}</span>
                    <span className="kh-pill-shimmer" aria-hidden="true" />
                  </span>
                  <a
                    href={HACKATHON_S3_PLAZA_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="hackathon-s3-plaza-pill"
                    className="kh-plaza-chip-dark"
                    title={HACKATHON_PLAZA_COPY[lang]}
                    aria-label={HACKATHON_PLAZA_COPY[lang]}
                  >
                    <span aria-hidden="true" className="kh-plaza-star">★</span>
                    <span>{cinemaCopy.plazaShort}</span>
                  </a>
                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="hero-github-oss-badge"
                    className="kh-oss-chip-hero"
                    title={ossCopy.heroBadgeTitle}
                    aria-label={ossCopy.heroBadgeTitle}
                  >
                    <span className="kh-oss-pulse-dot" aria-hidden="true" />
                    <GitHubIcon size={14} className="kh-oss-gh-icon" />
                    <span>{ossCopy.heroBadge}</span>
                    <span className="kh-oss-chip-sheen" aria-hidden="true" />
                  </a>
                </div>

                <h1 className="kh-cinema-h1 kh-stagger kh-stagger-2">
                  <span className="kh-cinema-h1-line1">{cinemaCopy.headlineLine1}</span>
                  <span className="kh-headline-gradient kh-cinema-h1-line2">{cinemaCopy.headlineLine2}</span>
                </h1>

                <p className="kh-hero-sub kh-cinema-sub kh-stagger kh-stagger-3">{cinemaCopy.subtitle}</p>

                {/* ONLY 2 Clean High-Tension Primary CTAs */}
                <div className="kh-hero-actions kh-cinema-actions kh-stagger kh-stagger-4">
                  <button
                    type="button"
                    className="kh-btn-magnetic-primary"
                    disabled={launching !== null}
                    data-testid="hero-guided-demo-btn"
                    onPointerMove={handleMagneticMove}
                    onPointerLeave={handleMagneticLeave}
                    onClick={() => void openGuidedDemo()}
                  >
                    <span className="kh-btn-sheen" aria-hidden="true" />
                    <span className="kh-btn-play-dot" aria-hidden="true">
                      <svg width={12} height={12} viewBox="0 0 24 24" fill="currentColor">
                        <path d="M7 4.8v14.4c0 .7.8 1.1 1.4.7l11.2-7.2a.85.85 0 0 0 0-1.4L8.4 4.1A.85.85 0 0 0 7 4.8z" />
                      </svg>
                    </span>
                    <span>{launching === "guided-demo" ? cinemaCopy.ctaGuidedOpening : cinemaCopy.ctaGuided}</span>
                    <span className="kh-cta-arrow" aria-hidden="true">
                      <Icon name="arrow" size={15} />
                    </span>
                  </button>

                  <button
                    type="button"
                    className="kh-btn-frosted-glass"
                    disabled={launching !== null}
                    onClick={() => void openHeroDemo()}
                  >
                    <Icon name="cube" size={16} />
                    <span>
                      {launching === "hero-demo" || launching === SHOWROOMS[0].id
                        ? cinemaCopy.ctaShowroomOpening
                        : cinemaCopy.ctaShowroom}
                    </span>
                  </button>
                </div>

                {/* Zero-Barrier 30s Quick-Entry Micro-Interaction Hook Bar */}
                <div className="kh-quick-hook-bar kh-stagger kh-stagger-4" data-testid="hero-quick-preset-bar">
                  <div className="kh-quick-hook-head">
                    <span className="kh-quick-hook-dot" aria-hidden="true" />
                    <span className="kh-quick-hook-label">{quickHookCopy.label}</span>
                  </div>
                  <div className="kh-quick-hook-pills">
                    <a
                      href="/homes/new?upload=1"
                      className="kh-quick-hook-pill is-upload"
                      data-testid="hero-preset-upload"
                    >
                      <Icon name="upload" size={13} />
                      <span>{quickHookCopy.upload}</span>
                    </a>
                    <a
                      href="/homes/new?preset=2br"
                      className="kh-quick-hook-pill"
                      data-testid="hero-preset-2br"
                    >
                      <span>{quickHookCopy.p2br}</span>
                    </a>
                    <a
                      href="/homes/new?preset=3br"
                      className="kh-quick-hook-pill"
                      data-testid="hero-preset-3br"
                    >
                      <span>{quickHookCopy.p3br}</span>
                    </a>
                    <a
                      href="/homes/new?preset=4br"
                      className="kh-quick-hook-pill"
                      data-testid="hero-preset-4br"
                    >
                      <span>{quickHookCopy.p4br}</span>
                    </a>
                  </div>
                </div>

                {/* Compact Text Link Right Below */}
                <div className="kh-hero-create-row kh-stagger kh-stagger-4">
                  <a
                    className="kh-hero-create-link"
                    href="/homes/new"
                    data-testid="hero-create-home-link"
                  >
                    <span>{cinemaCopy.ctaCreateLink}</span>
                    <span aria-hidden="true">→</span>
                  </a>
                  <span className="kh-hero-create-sep" aria-hidden="true">·</span>
                  <span className="kh-hero-create-note">{QUICK_TRY_COPY.hint[lang]}</span>
                </div>

                {/* Deterministic SSR-Synced Hero Glass Stats Row (CSS opacity+translateY reveal only; zero JS count-up) */}
                <div className="kh-metric-ticker kh-metric-cinema kh-stagger kh-stagger-5" data-testid="hero-metric-ticker">
                  {HERO_METRICS.map((m) => {
                    const value = kpis[m.key];
                    return (
                      <div key={m.key} className="kh-metric-cell" data-testid={m.testId} data-kpi-value={String(value)}>
                        <strong className="kh-metric-num" data-testid={`${m.testId}-value`}>
                          {m.prefix ? <span>{m.prefix[lang]}</span> : null}
                          {value}
                          <span>{m.suffix[lang]}</span>
                        </strong>
                        <small>{m.label[lang]}</small>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right Column: Rotating Neon Border-Beam Bare-Shell -> Laser-Scan -> Showroom Stage + Glowing 3D Liu Kanshan */}
              <div className="kh-hero-media kh-stagger kh-stagger-3">
                <div className="kh-hero-stage">
                  {/* Rotating Conic-Gradient Neon Border Beam Shell */}
                  <div
                    className="kh-cinema-beam-shell"
                    style={
                      reducedMotion
                        ? undefined
                        : {
                            transform: `perspective(1200px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                          }
                    }
                  >
                    <div
                      ref={heroFrameRef}
                      className={`kh-hero-frame kh-hero-frame-3d kh-renovation-stage is-stage-${heroStage}${heroManual ? " is-manual" : ""}`}
                      data-testid="hero-renovation-stage"
                      data-hero-stage={String(heroStage)}
                      data-hero-paused={heroPaused ? "true" : "false"}
                      data-hero-manual={heroManual ? "true" : "false"}
                      title={stageCopy.dragHint}
                      onPointerDown={handleStagePointerDown}
                      onPointerMove={handleStagePointerMove}
                      onPointerUp={handleStagePointerUp}
                      onPointerCancel={handleStagePointerUp}
                      onPointerLeave={handleStagePointerLeave}
                    >
                      {/* Base layer (z-0): 100% pixel-aligned raw concrete bare-shell apartment */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={resolvePublicAssetUrl("/showcase/hero-living-bare.jpg")}
                        alt={stageCopy.bareAlt}
                        className="kh-hero-img kh-hero-layer-bare"
                        data-testid="hero-bare-img"
                        draggable={false}
                      />

                      {/* Animated reveal layer (z-10): final sunny furnished showroom dynamically clipped */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={resolvePublicAssetUrl("/showcase/hero-living.jpg")}
                        alt={t("heroHeadline")}
                        className="kh-hero-img kh-hero-layer-final"
                        data-testid="hero-finished-img"
                        draggable={false}
                      />

                      {/* Enhanced Sci-Fi Architectural Blueprint & Cyan-Blue Laser Scan Beam (z-20) */}
                      <div
                        className={`kh-laser-scan${heroManual ? " is-manual" : ""}`}
                        data-testid="hero-laser-beam"
                        aria-hidden="true"
                      >
                        <span className="kh-laser-trail" />
                        <span className="kh-laser-ticks" />
                        <span className="kh-laser-ahead" />
                        <span className="kh-laser-beam-line" />
                        <span className="kh-laser-flare kh-laser-flare-top" />
                        <span className="kh-laser-flare kh-laser-flare-mid" />
                        <span className="kh-laser-flare kh-laser-flare-bot" />
                        <span className={`kh-laser-pct-chip${scanPct > 65 ? " is-left" : ""}`}>
                          <i className="kh-radar-dot cyan" />
                          <span>
                            {cinemaCopy.scanningBadge} · {scanPct}%
                          </span>
                        </span>
                        {heroManual && (
                          <span className="kh-laser-handle">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M8 7l-5 5 5 5" />
                              <path d="M16 7l5 5-5 5" />
                            </svg>
                          </span>
                        )}
                      </div>

                      <div className="kh-hero-frame-vignette" aria-hidden="true" />
                      <span className="kh-reticle kh-reticle-tl" aria-hidden="true" />
                      <span className="kh-reticle kh-reticle-tr" aria-hidden="true" />
                      <span className="kh-reticle kh-reticle-bl" aria-hidden="true" />
                      <span className="kh-reticle kh-reticle-br" aria-hidden="true" />

                      {/* Orbiting Frosted-Dark Glass Floating Callouts (Top corners — staggered float phases, never blocking center room) */}
                      <div className="kh-hero-telemetry kh-telemetry-top">
                        <span
                          className={`kh-telemetry-pill kh-float-phase-1 kh-stage-status-pill is-stage-${heroStage}`}
                          data-testid="hero-stage-status"
                        >
                          <i className={`kh-radar-dot ${heroStatusTone}`} aria-hidden="true" />
                          <span>{heroStatusText}</span>
                        </span>
                        <span className="kh-telemetry-pill kh-float-phase-2 kh-callout-roam">
                          <span>{cinemaCopy.floatingTopRight}</span>
                        </span>
                      </div>

                      {/* Sleek Interactive Bottom Glass Stage Dock */}
                      <div
                        className="kh-stage-controls"
                        role="group"
                        aria-label={stageCopy.dragHint}
                        data-testid="hero-stage-controls"
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <div className="kh-stage-pills">
                          <button
                            type="button"
                            className={`kh-stage-pill${heroStage === 1 ? " is-active" : ""}`}
                            aria-pressed={heroStage === 1}
                            data-testid="hero-stage-btn-1"
                            onClick={() => jumpToHeroStage(1)}
                          >
                            <span className="kh-pill-full">{stageCopy.pill1}</span>
                            <span className="kh-pill-short">{stageCopy.pill1Short}</span>
                          </button>
                          <button
                            type="button"
                            className={`kh-stage-pill${heroStage === 2 ? " is-active" : ""}`}
                            aria-pressed={heroStage === 2}
                            data-testid="hero-stage-btn-2"
                            onClick={() => jumpToHeroStage(2)}
                          >
                            <span className="kh-pill-full">{stageCopy.pill2}</span>
                            <span className="kh-pill-short">{stageCopy.pill2Short}</span>
                          </button>
                          <button
                            type="button"
                            className={`kh-stage-pill${heroStage === 3 ? " is-active" : ""}`}
                            aria-pressed={heroStage === 3}
                            data-testid="hero-stage-btn-3"
                            onClick={() => jumpToHeroStage(3)}
                          >
                            <span className="kh-pill-full">{stageCopy.pill3}</span>
                            <span className="kh-pill-short">{stageCopy.pill3Short}</span>
                          </button>
                        </div>
                        <button
                          type="button"
                          className="kh-stage-toggle"
                          data-testid="hero-stage-toggle"
                          onClick={toggleHeroPlayback}
                        >
                          {!heroPaused && !heroManual ? (
                            <>
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <rect x="6" y="5" width="4.5" height="14" rx="1.2" />
                                <rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
                              </svg>
                              <span>{stageCopy.pause}</span>
                            </>
                          ) : (
                            <>
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                                <path d="M3 3v5h5" />
                              </svg>
                              <span>{stageCopy.replay}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Official Animated 3D Liu Kanshan Companion Dock on Luminous Midnight Glass Pedestal */}
                  <div className="kh-mascot-dock kh-mascot-cinema" data-testid="hero-mascot-dock">
                    <div className="kh-mascot-figure kh-mascot-pedestal">
                      <span className="kh-pedestal-glow" aria-hidden="true" />
                      <span className="kh-pedestal-ring" aria-hidden="true" />
                      <KanshanMascot
                        variant="hero"
                        action={heroMascotAction}
                        hoverAction={heroMascotHover}
                        size={96}
                        interactive
                        alt="知乎官方北极狐刘看山吉祥物"
                        onInteract={cycleHeroStageFromMascot}
                      />
                    </div>
                    <button
                      type="button"
                      className="kh-mascot-bubble kh-mascot-bubble-cinema"
                      data-testid="hero-mascot-speech"
                      onClick={cycleHeroStageFromMascot}
                    >
                      <div className="kh-mascot-bubble-head">
                        <span className="kh-mascot-name-pill">
                          <KanshanLogo size={14} variant="badge" />
                          <span>{MASCOT_ROLE_TAG[lang]}</span>
                        </span>
                        <span className="kh-mascot-dots" aria-hidden="true">
                          {([1, 2, 3] as const).map((s) => (
                            <i key={s} className={s === heroStage ? "on" : undefined} />
                          ))}
                        </span>
                      </div>
                      <p key={`${lang}-${heroStage}`} className="kh-mascot-speech-text">
                        {stageSpeeches[heroStage]}
                      </p>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Luminous Dark Feature Marquee Strip */}
          <section className="kh-marquee-band kh-marquee-cinema" aria-label="Core spatial features">
            <div className="kh-marquee-viewport">
              <div className="kh-marquee-track">
                {[0, 1].map((dup) => (
                  <div key={dup} className="kh-marquee-group" aria-hidden={dup === 1 || undefined}>
                    {marqueeList.map((item) => (
                      <span key={`${dup}-${item}`} className="kh-marquee-item">
                        <KanshanLogo size={16} variant="badge" className="kh-marquee-logo" />
                        <span>{item}</span>
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Section 2: Apple x Linear Interactive Spotlight Bento Showcase (6 Tiles, 4 Live Mini-Widgets) */}
          <HeroBentoShowcase
            lang={lang}
            reducedMotion={reducedMotion}
            onLaunchDemo={() => void openGuidedDemo()}
          />
        </div>

        {/* Section 3: Upgraded 3D Showroom Gallery (#F5F6F8 band — smooth transition from Dark Flagship Bento) */}
        <section
          id="showroom"
          ref={showroomReveal.ref}
          className={`kh-band kh-band-muted kh-showroom-band kh-reveal${showroomReveal.visible ? " is-visible" : ""}`}
          aria-labelledby="showroom-h"
        >
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="showroom-h">{t("showroomTitle")}</h2>
                <p>{t("showroomLead")}</p>
              </div>
            </div>

            <div className="kh-showroom-grid">
              {SHOWROOMS.map((sr, idx) => (
                <ShowroomCard
                  key={sr.id}
                  sr={sr}
                  idx={idx}
                  busy={launching === sr.id}
                  disabled={launching !== null}
                  reducedMotion={reducedMotion}
                  t={t}
                  onLaunch={() => void launchShowroom(sr)}
                />
              ))}
            </div>
          </div>
        </section>

        {/* Section 4: My Projects (#FFFFFF band — Strictly ZERO Add-Home when !user) */}
        <section id="projects" className="kh-band kh-band-white" aria-labelledby="homes-h" data-testid="my-homes-section">
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="homes-h">{!user || (homes && homes.length > 0) ? t("myHomes") : t("quickStartTitle")}</h2>
                <p>{t("homesLead")}</p>
              </div>
              {user && (
                <a
                  className="btn-pill primary small"
                  href="/homes/new"
                  data-testid="projects-add-home-btn"
                  onClick={(e) => openNewHome(e, t("addHome"))}
                >
                  <Icon name="plus" size={14} /> {t("addHome")}
                </a>
              )}
            </div>

            {!homes && !error && (
              <div className="kh-loading-row muted">
                <span className="kh-spinner" aria-hidden="true" />
                <span>{t("homeLoading")}</span>
              </div>
            )}

            {homes && homes.length === 0 && (
              user ? (
                <div className="kh-quickstart-strip">
                  <a className="kh-qs-item" href="/homes/new" onClick={(e) => openNewHome(e, t("quickStartUpload"))}>
                    <span className="kh-qs-icon">
                      <Icon name="upload" size={20} />
                    </span>
                    <span className="kh-qs-copy">
                      <b>{t("quickStartUpload")}</b>
                      <small>{t("quickStartUploadSub")}</small>
                    </span>
                    <Icon name="arrow" size={16} />
                  </a>
                  <a className="kh-qs-item" href="/homes/new" onClick={(e) => openNewHome(e, t("quickStartTemplate"))}>
                    <span className="kh-qs-icon">
                      <Icon name="plan" size={20} />
                    </span>
                    <span className="kh-qs-copy">
                      <b>{t("quickStartTemplate")}</b>
                      <small>{t("quickStartTemplateSub")}</small>
                    </span>
                    <Icon name="arrow" size={16} />
                  </a>
                  <a className="kh-qs-item" href="/e/sg-tengah-a" target="_blank" rel="noreferrer">
                    <span className="kh-qs-icon">
                      <Icon name="home" size={20} />
                    </span>
                    <span className="kh-qs-copy">
                      <b>{t("quickStartGroup")}</b>
                      <small>{t("quickStartGroupSub")}</small>
                    </span>
                    <Icon name="arrow" size={16} />
                  </a>
                </div>
              ) : (
                <div className="kh-guest-notice-card kh-guest-notice-full" data-testid="projects-guest-notice">
                  <span className="kh-guest-notice-badge">{guestProjectsCopy.badge}</span>
                  <h3>{guestProjectsCopy.title}</h3>
                  <p>{guestProjectsCopy.desc}</p>
                  <button
                    type="button"
                    className="btn-pill primary small"
                    data-testid="projects-guest-login-btn"
                    onClick={() =>
                      openAuthModal({
                        actionLabel: guestProjectsCopy.actionLabel,
                        reason: guestProjectsCopy.reason,
                      })
                    }
                  >
                    <span>{guestProjectsCopy.cta}</span>
                  </button>
                </div>
              )
            )}

            {homes && homes.length > 0 && (
              <>
                <div className="home-grid">
                  {homes.map((h) => (
                    <HomeCard
                      key={h.id}
                      h={h}
                      lang={lang}
                      t={t}
                      cloning={cloning === h.id}
                      onClone={() => void cloneDemo(h)}
                      onRename={() => rename(h)}
                      onDelete={() => remove(h)}
                    />
                  ))}
                  {user ? (
                    <a
                      className="home-card add"
                      href="/homes/new"
                      data-testid="projects-add-home-card"
                      onClick={(e) => openNewHome(e, t("addHome"))}
                    >
                      <span className="add-icon">
                        <Icon name="plus" size={26} />
                      </span>
                      <b>{t("addHome")}</b>
                      <span>{t("dropPlanHint")}</span>
                    </a>
                  ) : (
                    <div className="home-card kh-guest-notice-card" data-testid="projects-guest-notice">
                      <span className="kh-guest-notice-badge">{guestProjectsCopy.badge}</span>
                      <h3>{guestProjectsCopy.title}</h3>
                      <p>{guestProjectsCopy.desc}</p>
                      <button
                        type="button"
                        className="btn-pill primary small"
                        data-testid="projects-guest-login-btn"
                        onClick={() =>
                          openAuthModal({
                            actionLabel: guestProjectsCopy.actionLabel,
                            reason: guestProjectsCopy.reason,
                          })
                        }
                      >
                        <span>{guestProjectsCopy.cta}</span>
                      </button>
                    </div>
                  )}
                </div>

                {recent.length > 0 && (
                  <div className="recent kh-recent">
                    <h3 className="kh-sub-heading">{t("recentPlans")}</h3>
                    <div className="table-card">
                      <table>
                        <thead>
                          <tr>
                            <th>{t("colPlan")}</th>
                            <th>{t("colHome")}</th>
                            <th className="num">{t("colTotal")}</th>
                            <th>{t("colChecks")}</th>
                            <th>{t("colUpdated")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recent.map(({ h, p }) => (
                            <tr key={p.id}>
                              <td>
                                <a href={homeLink(h, p)}>{planTitle(h, p, t)}</a>
                              </td>
                              <td>{homeName(h, lang, t)}</td>
                              <td className="num">{money(p.currency, p.totalLocal)}</td>
                              <td className={`${checkLabel(p.risks, p.warns, lang, t).tone}-text`}>
                                {checkLabel(p.risks, p.warns, lang, t).text}
                              </td>
                              <td className="muted">{ago(p.updatedAt, lang)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* Section 5: Interactive 5-Step Conversational Workflow Strip */}
        <section
          id="workflow"
          ref={workflowReveal.ref}
          className={`kh-band kh-band-muted kh-workflow-band kh-reveal${workflowReveal.visible ? " is-visible" : ""}`}
          aria-labelledby="workflow-h"
          onMouseEnter={() => setWorkflowPaused(true)}
          onMouseLeave={() => setWorkflowPaused(false)}
        >
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <span className="kh-section-eyebrow">
                  <KanshanLogo size={16} variant="mark" />
                  <span>{WORKFLOW_COPY.eyebrow[lang]}</span>
                </span>
                <h2 id="workflow-h">{WORKFLOW_COPY.title[lang]}</h2>
                <p>{WORKFLOW_COPY.lead[lang]}</p>
              </div>
              <button
                type="button"
                className="btn-pill ghost small kh-wf-head-cta"
                disabled={launching !== null}
                onClick={() => void openGuidedDemo()}
              >
                <span>{WORKFLOW_COPY.cta[lang]}</span>
                <Icon name="arrow" size={14} />
              </button>
            </div>

            <div className="kh-wf-rail-wrap">
              {/* Animated dashed connector with flowing blue light dot */}
              <div className="kh-wf-connector" aria-hidden="true">
                <span className="kh-wf-connector-dot" />
              </div>

              <div className="kh-wf-grid" role="tablist" aria-label={WORKFLOW_COPY.eyebrow[lang]}>
                {WORKFLOW_STEPS.map((step, idx) => {
                  const active = idx === activeStep;
                  const done = idx < activeStep;
                  return (
                    <button
                      key={step.num}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`kh-wf-node${active ? " is-active" : ""}${done ? " is-done" : ""}`}
                      data-testid={`workflow-step-${idx + 1}`}
                      onClick={() => {
                        setActiveStep(idx);
                        setWorkflowPaused(true);
                      }}
                    >
                      <div className="kh-wf-node-top">
                        <span className="kh-wf-num">{step.num}</span>
                        <span className="kh-wf-tag">{step.tag[lang]}</span>
                      </div>
                      <h3>{step.title[lang]}</h3>
                      <p>{step.desc[lang]}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Active-Step Preview Strip */}
            <div className="kh-wf-preview" key={`${lang}-${currentWfStep.num}`}>
              <div className="kh-wf-preview-left">
                <KanshanMascot
                  variant="avatar"
                  action={(["idle", "laptop", "greet", "laptop", "ball"] as const)[activeStep] ?? "laptop"}
                  size={52}
                  alt="刘看山 AI 顾问"
                />
                <div className="kh-wf-preview-copy">
                  <b>
                    {currentWfStep.num} · {currentWfStep.title[lang]}
                  </b>
                  <span>{currentWfStep.prompt[lang]}</span>
                </div>
              </div>
              <div className="kh-wf-preview-right">
                <span className="kh-wf-metric-badge">
                  <i className="kh-radar-dot ok" aria-hidden="true" />
                  <span>{currentWfStep.metric[lang]}</span>
                </span>
                <button
                  type="button"
                  className="btn-pill primary small"
                  disabled={launching !== null}
                  onClick={() => void openGuidedDemo()}
                >
                  <span>{WORKFLOW_COPY.cta[lang]}</span>
                  <Icon name="arrow" size={14} />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Section 6: Zhihu S3 4-API Ecosystem Insights Strip (#FFFFFF band) */}
        <ZhihuInsightsCard lang={lang} />

        {/* Section 7: Core Capabilities Strip (#F5F6F8 band) */}
        <section
          ref={capsReveal.ref}
          className={`kh-band kh-band-muted kh-reveal${capsReveal.visible ? " is-visible" : ""}`}
          aria-labelledby="caps-h"
        >
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="caps-h">{t("capsTitle")}</h2>
                <p>{t("capsLead")}</p>
              </div>
            </div>
            <div className="kh-caps-grid">
              {CAPABILITIES.map((cap, idx) => (
                <div
                  key={cap.titleKey}
                  className="kh-cap-card kh-reveal-card"
                  style={{ transitionDelay: `${idx * 65}ms` }}
                >
                  <span className="kh-cap-icon">
                    <Icon name={cap.icon} size={18} />
                  </span>
                  <h3>{t(cap.titleKey)}</h3>
                  <p>{t(cap.descKey)}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="kh-footer kh-footer-oss-enhanced">
        <div className="kh-container">
          <div className="kh-footer-oss-card" data-testid="footer-oss-card">
            <div className="kh-footer-oss-info">
              <span className="kh-footer-oss-icon-box" aria-hidden="true">
                <GitHubIcon size={19} />
              </span>
              <div className="kh-footer-oss-copy">
                <div className="kh-footer-oss-headline">
                  <span className="kh-footer-mit-pill">{ossCopy.footerBadge}</span>
                  <strong>{ossCopy.footerTitle}</strong>
                </div>
                <p className="kh-footer-oss-sub">{ossCopy.footerSub}</p>
              </div>
            </div>
            <div className="kh-footer-oss-actions">
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="kh-footer-oss-btn is-github"
                data-testid="footer-github-oss-link"
                title={ossCopy.heroBadgeTitle}
              >
                <GitHubIcon size={15} className="kh-footer-oss-btn-icon" />
                <span>{ossCopy.footerLinkText}</span>
              </a>
              <a
                href={OPEN_SOURCE_PAGE_PATH}
                className="kh-footer-oss-btn is-credits"
                data-testid="footer-open-source-credits-link"
                title={ossCopy.creditsLinkLabel}
              >
                <Icon name="shield" size={14} />
                <span>{ossCopy.creditsCardCta}</span>
              </a>
              <a
                href={HACKATHON_S3_PLAZA_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="kh-footer-oss-btn is-plaza"
                data-testid="footer-zhihu-s3-link"
                title={HACKATHON_PLAZA_COPY[lang]}
              >
                <span aria-hidden="true" className="kh-footer-plaza-star">★</span>
                <span>{ossCopy.footerPlazaLabel}</span>
              </a>
            </div>
          </div>

          <div className="kh-footer-inner kh-footer-meta-row">
            <span className="kh-footer-brand">
              <KanshanLogo size={24} variant="badge" animated />
              <b>{t("title")}</b>
              <span className="muted">· {t("tagline")}</span>
            </span>
            <div className="kh-footer-links">
              <a href="/help">{t("navHelp")}</a>
              <a href={OPEN_SOURCE_PAGE_PATH} data-testid="footer-meta-open-source-link">
                {ossCopy.creditsLinkLabel}
              </a>
              <span className="muted">{t("demoData")}</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Mobile-only Sticky Bottom Conversion Bar (<= 768px, unauthenticated visitors) */}
      {!user && (
        <div className="kh-mobile-growth-bar" data-testid="mobile-growth-cta-bar" role="region" aria-label={quickHookCopy.label}>
          <a href="/homes/new" className="kh-mgb-secondary" data-testid="mobile-growth-new-home">
            <Icon name="upload" size={15} />
            <span>{quickHookCopy.mobileCreate}</span>
          </a>
          <button
            type="button"
            className="kh-mgb-primary"
            data-testid="mobile-growth-login-btn"
            onClick={() =>
              openAuthModal({
                intent: "general",
                actionLabel: quickHookCopy.mobileLogin,
                nextPath: "/homes/new",
              })
            }
          >
            <span className="zhihu-icon inverted" aria-hidden="true">知</span>
            <span>{quickHookCopy.mobileLogin}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function ShowroomCard({
  sr,
  idx,
  busy,
  disabled,
  reducedMotion,
  t,
  onLaunch,
}: {
  sr: ShowroomCardSpec;
  idx: number;
  busy: boolean;
  disabled: boolean;
  reducedMotion: boolean;
  t: Translate;
  onLaunch: () => void;
}) {
  const [cardTilt, setCardTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  const onMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (reducedMotion || e.pointerType === "touch") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setCardTilt({
      rx: Number((-ny * 5.2).toFixed(2)),
      ry: Number((nx * 5.2).toFixed(2)),
    });
  };

  const onLeave = () => {
    if (cardTilt.rx !== 0 || cardTilt.ry !== 0) {
      setCardTilt({ rx: 0, ry: 0 });
    }
  };

  const isTilted = cardTilt.rx !== 0 || cardTilt.ry !== 0;

  return (
    <article
      className={`kh-sr-card kh-sr-card-flagship kh-reveal-card${isTilted ? " is-tilted" : ""}`}
      style={{
        transitionDelay: isTilted ? "0ms" : `${idx * 80}ms`,
        transform:
          !reducedMotion && isTilted
            ? `perspective(950px) rotateX(${cardTilt.rx}deg) rotateY(${cardTilt.ry}deg) translateY(-5px)`
            : undefined,
      }}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      <div className="kh-sr-cover">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={resolvePublicAssetUrl(sr.image)} alt={t(sr.titleKey)} className="kh-sr-img" loading="lazy" />
        <span className="kh-sr-tag">{t(sr.tagKey)}</span>
      </div>
      <div className="kh-sr-body">
        <h3>{t(sr.titleKey)}</h3>
        <p className="kh-sr-meta">{t(sr.metaKey)}</p>
        <button
          type="button"
          className="kh-sr-cta"
          disabled={disabled}
          onClick={onLaunch}
        >
          <span>{busy ? t("showroomOpening") : t("showroomOpenCta")}</span>
          <span className="kh-sr-cta-arrow" aria-hidden="true">
            <Icon name="arrow" size={15} />
          </span>
        </button>
      </div>
    </article>
  );
}

function Cover({ h, lang, t, className }: { h: HomeSummary; lang: Lang; t: Translate; className: string }) {
  if (h.cover) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={className} src={h.cover} alt="" />;
  }
  return (
    <div className={`${className} cover-plan`}>
      {h.outline ? (
        <PlanOutlineSvg outline={h.outline} label={homeName(h, lang, t)} />
      ) : (
        <span className="cover-empty">
          <Icon name="upload" size={30} />
        </span>
      )}
    </div>
  );
}

function status(h: HomeSummary, t: Translate): { label: string; tone: string } {
  if (h.awaitingFloorplan) return { label: t("awaitingPlan"), tone: "warn" };
  if (h.plans.some((p) => p.items || p.messages)) return { label: t("designing"), tone: "ok" };
  return { label: t("notStarted"), tone: "plain" };
}

function HomeCard({
  h,
  lang,
  t,
  cloning,
  onClone,
  onRename,
  onDelete,
}: {
  h: HomeSummary;
  lang: Lang;
  t: Translate;
  cloning: boolean;
  onClone: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const s = status(h, t);
  const p = latestPlan(h);
  const check = checkLabel(
    h.plans.reduce((n, x) => n + x.risks, 0),
    h.plans.reduce((n, x) => n + x.warns, 0),
    lang,
    t,
  );
  const priced = h.plans.filter((x) => x.totalLocal > 0);
  const cheapest = priced.length ? Math.min(...priced.map((x) => x.totalLocal)) : 0;
  return (
    <article className="home-card">
      <a className="home-card-link" href={homeLink(h, p)}>
        <div className="home-card-cover">
          <Cover h={h} lang={lang} t={t} className="home-card-img" />
          <span className={`chip floating ${h.isDemo ? "ok" : s.tone}`}>{h.isDemo ? t("demoBadge") : s.label}</span>
        </div>
        <div className="home-card-body">
          <div className="row-between">
            <b className="home-card-title">{homeName(h, lang, t)}</b>
            <span className="muted small nowrap">
              {[h.market, h.outline ? fmtArea(h.outline.area, h.units) : null].filter(Boolean).join(" · ")}
            </span>
          </div>
          <div className="row-between small">
            <span className="muted">
              {count(h.plans.length, t("plansN"), lang)}
              {p?.items ? ` · ${money(p.currency, cheapest)}` : ""}
            </span>
            {!h.awaitingFloorplan && <span className={`${check.tone}-text`}>{check.text}</span>}
          </div>
        </div>
      </a>
      {h.isDemo ? (
        <div className="home-card-foot">
          <button type="button" className="btn-pill primary small" disabled={cloning} onClick={onClone}>
            {cloning ? t("cloningDemo") : t("cloneDemo")}
          </button>
        </div>
      ) : (
        <details className="card-menu">
          <summary aria-label={t("planActions")}>
            <Icon name="more" />
          </summary>
          <div>
            <button type="button" onClick={onRename}>
              {t("renameHome")}
            </button>
            <button type="button" className="danger" onClick={onDelete}>
              {t("deleteHome")}
            </button>
          </div>
        </details>
      )}
    </article>
  );
}
