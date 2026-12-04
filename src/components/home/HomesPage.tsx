"use client";

// Modern Kujiale / Coohom Product Homepage + Animated Hero Stage + Arctic Fox Mascot + 3D Showroom Gallery + My Projects
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { HomeSummary, PlanSummary } from "@/lib/home/summary";
import type { Lang } from "@/lib/home/types";
import { fmtArea } from "@/lib/home/units";
import { appendDemoQuery } from "@/lib/home/demoScript"; // Demo Mode
import { useActionDialog } from "./ActionDialog";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { useAuth } from "@/components/auth/AuthProvider";
import { KanshanLogo } from "./KanshanLogo";
import { KanshanMascot, type KanshanAction } from "./KanshanMascot";
import { ZhihuInsightsCard } from "./ZhihuInsightsCard";
import { useScrollReveal } from "./useScrollReveal";
import { Brand, Icon, LangSwitch, PlanOutlineSvg, ago, checkLabel, count, displayHomeName, money, useLang, type IconName, type Translate } from "./ui";

const HACKATHON_S3_PLAZA_URL =
  process.env.NEXT_PUBLIC_S3_PLAZA_URL ||
  "https://hackathon-s3.event.zhihu.com/?utm_source=kanshan_home&utm_medium=homepage";

const HACKATHON_PLAZA_COPY: Record<Lang, string> = {
  en: "Zhihu Hackathon S3 Entry · Try, Feedback & Upvote on Event Plaza ↗",
  "zh-Hans": "知乎黑客松 S3 参赛作品 · 去活动广场体验反馈 / 点赞评论 ↗",
  "zh-Hant": "知乎黑客松 S3 參賽作品 · 去活動廣場體驗反饋 / 點讚評論 ↗",
  ja: "知乎ハッカソン S3 応募作品 · イベント広場で体験・応援 ↗",
};

const QUICK_TRY_COPY = {
  pill: {
    en: "⚡ 30s Demo Tour (Read-Only 3D Showcase · Sign In to Edit)",
    "zh-Hans": "⚡ 30 秒 3D 样板间导览（只读浏览 · 评委一键体验）",
    "zh-Hant": "⚡ 30 秒 3D 樣板間導覽（唯讀瀏覽 · 評委一鍵體驗）",
    ja: "⚡ 30秒 3D デモ見学（閲覧専用・ログインで編集）",
  },
  opening: {
    en: "Launching 30s Read-Only Demo Tour…",
    "zh-Hans": "正在进入 30 秒只读样板间导览…",
    "zh-Hant": "正在進入 30 秒唯讀樣板間導覽…",
    ja: "30秒デモツアーを起動中…",
  },
  hint: {
    en: "Passive read-only 3D showcase · Sign in via Zhihu or 1-Click Judge Sandbox to edit & AI-design",
    "zh-Hans": "支持只读浏览官方 3D 样板间 · 登录后或评委一键沙盒解锁全套编辑、AI 设计与导出",
    "zh-Hant": "支援唯讀瀏覽官方 3D 樣板間 · 登入後或評委一鍵沙盒解鎖全套編輯、AI 設計與匯出",
    ja: "公式 3D モデルルームを閲覧可能・ログインまたは審査員サンドボックスで全機能解放",
  },
} satisfies Record<string, Record<Lang, string>>;

const MASCOT_SPEECHES: Record<Lang, readonly string[]> = {
  "zh-Hans": [
    "嗨！我是看山，5 轮对话带你把毛坯装成精装样板间～",
    "支持第一人称进屋逛双卫厨房、抬头看真实吊顶！",
    "逛家具店拿不准尺码？点一下餐桌就能测四向过道净距！",
  ],
  "zh-Hant": [
    "嗨！我係看山，5 輪對話帶你將毛坯裝成精裝示範單位～",
    "支援第一人稱入屋逛雙衛廚房、抬頭睇真實吊頂！",
    "行傢俬店唔確定尺寸？點一下餐枱即可測四向過道淨距！",
  ],
  en: [
    "Hi! I'm Kanshan — 5 chat turns transform a bare shell into a full 3D showroom!",
    "Walk inside at 1.62m eye height to inspect dual baths, kitchen & layered ceilings!",
    "Unsure about furniture size? Click any table for instant 4-way clearance checks!",
  ],
  ja: [
    "こんにちは、看山です！5回の対話でスケルトンを3Dモデルルームへ仕上げます！",
    "1.62mの一人称視点でキッチン・浴室・リアルな天井まで自由に散策できます！",
    "家具のサイズに迷ったら、テーブルをクリックして4方向の通路幅を即チェック！",
  ],
};

const MASCOT_ROLE_TAG: Record<Lang, string> = {
  "zh-Hans": "刘看山 · AI 家装设计师",
  "zh-Hant": "劉看山 · AI 家裝設計師",
  en: "Kanshan · AI Home Designer",
  ja: "看山 · AI ホームデザイナー",
};

const TELEMETRY_PILLS: Record<Lang, readonly { tone: "blue" | "ok" | "cyan" | "warn"; text: string }[]> = {
  "zh-Hans": [
    { tone: "blue", text: "✨ 5 轮对话：毛坯 → 满配精装" },
    { tone: "ok", text: "🚶 1.62m 第一人称进屋漫游" },
    { tone: "cyan", text: "📐 模拟人生家具尺码 100分 适配" },
    { tone: "warn", text: "⚡ 水走顶 · 电走地 5 地规范" },
    { tone: "blue", text: "🏭 佛山直采对比核价 · 透明省钱" },
  ],
  "zh-Hant": [
    { tone: "blue", text: "✨ 5 輪對話：毛坯 → 滿配精裝" },
    { tone: "ok", text: "🚶 1.62m 第一人稱入屋漫遊" },
    { tone: "cyan", text: "📐 模擬人生傢俬尺碼 100分 適配" },
    { tone: "warn", text: "⚡ 水走頂 · 電走地 5 地規範" },
    { tone: "blue", text: "🏭 佛山直採對比核價 · 透明慳錢" },
  ],
  en: [
    { tone: "blue", text: "✨ 5 Turns: Bare Shell → Full Showroom" },
    { tone: "ok", text: "🚶 1.62m First-Person Walkthrough" },
    { tone: "cyan", text: "📐 Sims-Style 100/100 Furniture Fit" },
    { tone: "warn", text: "⚡ Ceiling-Water · Floor-Power 5-Region MEP" },
    { tone: "blue", text: "🏭 Foshan Direct vs Local Audit" },
  ],
  ja: [
    { tone: "blue", text: "✨ 5ターン対話：空室 → フル内装" },
    { tone: "ok", text: "🚶 1.62m 一人称ウォークスルー" },
    { tone: "cyan", text: "📐 シムズ風 家具サイズ100点判定" },
    { tone: "warn", text: "⚡ 天井給水・床配線 5地域MEP規格" },
    { tone: "blue", text: "🏭 仏山工場直採 透明見積比較" },
  ],
};

type MetricTickerSpec = {
  target: number;
  suffix: Record<Lang, string>;
  label: Record<Lang, string>;
};

const HERO_METRICS: readonly MetricTickerSpec[] = [
  {
    target: 39,
    suffix: { "zh-Hans": " 件", "zh-Hant": " 件", en: " pcs", ja: " 点" },
    label: { "zh-Hans": "全屋精装样板陈设", "zh-Hant": "全屋精裝樣板陳設", en: "Full Showroom Staging", ja: "全室モデル家具配置" },
  },
  {
    target: 5,
    suffix: { "zh-Hans": " 地", "zh-Hant": " 地", en: " Reg", ja: " 地域" },
    label: { "zh-Hans": "水电规范引擎", "zh-Hant": "水電規範引擎", en: "MEP Code Regions", ja: "設備規格エンジン" },
  },
  {
    target: 11,
    suffix: { "zh-Hans": " 条", "zh-Hant": " 條", en: " Rules", ja: " 項目" },
    label: { "zh-Hans": "格局风水规则", "zh-Hant": "格局風水規則", en: "Spatial Fengshui Rules", ja: "空間風水ルール" },
  },
  {
    target: 40,
    suffix: { "zh-Hans": "HQ", "zh-Hant": "HQ", en: "HQ", ja: "HQ" },
    label: { "zh-Hans": "佛山源头直采", "zh-Hant": "佛山源頭直採", en: "Foshan Direct Container", ja: "仏山工場直結コンテナ" },
  },
];

const MARQUEE_ITEMS: Record<Lang, readonly string[]> = {
  "zh-Hans": [
    "刘看山 AI 伴游",
    "AI 对话式造家",
    "第一人称步行漫游",
    "吊顶立体剖面图解",
    "模拟人生家具尺码测距",
    "5 地水电 X 光透视",
    "传统堪舆×现代人居格局风水",
    "佛山工厂拆单直连",
  ],
  "zh-Hant": [
    "劉看山 AI 伴遊",
    "AI 對話式造家",
    "第一人稱步行漫遊",
    "吊頂立體剖面圖解",
    "模擬人生傢俬尺碼測距",
    "5 地水電 X 光透視",
    "傳統堪輿×現代人居格局風水",
    "佛山工廠拆單直連",
  ],
  en: [
    "Liu Kanshan AI Companion",
    "5-Turn AI Conversational Design",
    "1.62m First-Person Walkthrough",
    "3D Ceiling Cross-Section Diagrams",
    "Sims-Style Furniture Sizer & Clearance",
    "5-Region MEP X-Ray Routing",
    "Spatial Fengshui × Modern Ergonomics",
    "Foshan Factory CNC Direct Sync",
  ],
  ja: [
    "知乎・劉看山 AI コンパニオン",
    "AI対話式3Dホーム設計",
    "1.62m一人称ウォークスルー",
    "天井立体断面ガイド",
    "シムズ風家具サイズ＆通路計測",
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
      "zh-Hans": "39 件全屋家具与厨卫定制柜零穿模摆位，支持模拟人生式实时拖拉测尺码",
      "zh-Hant": "39 件全屋傢俬與廚衛訂造櫃零穿模擺位，支援模擬人生式即時拖拉測尺碼",
      en: "39 zero-clip fixtures & custom cabinetry with Sims-style live clearance sizing",
      ja: "39点の家具と造作収納をゼロ干渉配置、シムズ風の通路幅リアルタイム計測",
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
];

const WORKFLOW_COPY = {
  eyebrow: {
    "zh-Hans": "5 轮对话式造家全链路",
    "zh-Hant": "5 輪對話式造家全鏈路",
    en: "5-Turn Conversational Build Pipeline",
    ja: "5ターン対話式ホーム構築フロー",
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

function splitHeroHeadline(raw: string): { lead: string; accent: string } {
  const arrowIdx = raw.indexOf("⇄");
  if (arrowIdx > 0) {
    return { lead: raw.slice(0, arrowIdx).trim(), accent: raw.slice(arrowIdx).trim() };
  }
  const commaIdx = raw.indexOf("，");
  if (commaIdx > 0) {
    return { lead: raw.slice(0, commaIdx + 1), accent: raw.slice(commaIdx + 1).trim() };
  }
  return { lead: raw, accent: "" };
}

export default function HomesPage() {
  const [lang, setLang, t] = useLang();
  const { user, requireAuth, handleAuthRequired } = useAuth();
  const { confirm: askConfirm, prompt: askPrompt, dialog: actionDialog } = useActionDialog(t);
  const [homes, setHomes] = useState<HomeSummary[] | null>(null);
  const [cloning, setCloning] = useState<string | null>(null);
  const [launching, setLaunching] = useState<string | null>(null);
  const [error, setError] = useState("");
  const reducedMotion = useReducedMotion();

  // Hero interactive mascot speech bubble + 3D perspective hover tilt + metric count-up
  const [speechIdx, setSpeechIdx] = useState(0);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });
  const [metricVals, setMetricVals] = useState<number[]>(() => HERO_METRICS.map((m) => m.target));

  // Interactive 5-step conversational workflow highlight
  const [activeStep, setActiveStep] = useState(0);
  const [workflowPaused, setWorkflowPaused] = useState(false);

  // Scroll-reveal section hooks
  const workflowReveal = useScrollReveal<HTMLElement>();
  const showroomReveal = useScrollReveal<HTMLElement>();
  const capsReveal = useScrollReveal<HTMLElement>();
  const metricAnimatedRef = useRef(false);

  // Smooth count-up for hero metric ticker on mount (respects reduced motion)
  useEffect(() => {
    if (reducedMotion || metricAnimatedRef.current) {
      setMetricVals(HERO_METRICS.map((m) => m.target));
      return;
    }
    metricAnimatedRef.current = true;
    const duration = 900;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setMetricVals(HERO_METRICS.map((m) => Math.max(1, Math.round(m.target * eased))));
      if (p < 1) raf = requestAnimationFrame(tick);
      else setMetricVals(HERO_METRICS.map((m) => m.target));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reducedMotion]);

  // Live cycling speech bubble for Hero Arctic Fox companion
  useEffect(() => {
    if (reducedMotion) return;
    const id = window.setInterval(() => {
      setSpeechIdx((prev) => (prev + 1) % 3);
    }, 4400);
    return () => window.clearInterval(id);
  }, [reducedMotion]);

  // Auto-cycling active step in the 5-step workflow strip
  useEffect(() => {
    if (reducedMotion || workflowPaused) return;
    const id = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % WORKFLOW_STEPS.length);
    }, 2800);
    return () => window.clearInterval(id);
  }, [reducedMotion, workflowPaused]);

  function handleStagePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (reducedMotion || e.pointerType === "touch") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-ny * 7).toFixed(2)),
      ry: Number((nx * 7).toFixed(2)),
    });
  }

  function handleStagePointerLeave() {
    setTilt({ rx: 0, ry: 0 });
  }

  async function reloadHomes() {
    const r = await fetch("/api/homes", { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    setHomes((await r.json()).homes);
  }

  function openNewHome(e?: { preventDefault: () => void }, label?: string) {
    e?.preventDefault();
    void requireAuth({
      actionLabel: label ?? t("navNewProject"),
      reason: "请先登录后再新建房屋或上传户型图（支持知乎登录或评委一键独立沙盒）。",
      onAuthed: () => {
        location.href = "/homes/new";
      },
    });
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
      reason: "请先登录后再复制官方示范屋到个人空间进行自由编辑（支持知乎登录或评委一键独立沙盒）。",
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
      reason: "请先登录后再基于样板间创建你的可编辑 3D 方案（支持知乎登录或评委一键独立沙盒）。",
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
      setLaunching(null);
      await launchShowroom(SHOWROOMS[0]);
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
      setLaunching(null);
      await launchShowroom(SHOWROOMS[0], { demo: true, launchKey: "guided-demo" });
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

  const headlineParts = splitHeroHeadline(t("heroHeadline"));
  const speeches = MASCOT_SPEECHES[lang];
  const telemetry = TELEMETRY_PILLS[lang];
  const marqueeList = MARQUEE_ITEMS[lang];
  const currentWfStep = WORKFLOW_STEPS[activeStep] ?? WORKFLOW_STEPS[0];

  return (
    <div className="kh-page">
      {actionDialog}

      {/* Sticky Pure-White Navbar (60px) */}
      <header className="kh-nav">
        <div className="kh-nav-inner">
          <div className="kh-nav-left">
            <div className="kh-brand-wrap">
              <Brand label={t("title")} size={34} animated />
              <a className="kh-brand-name" href="/">
                <b>{t("title")}</b>
              </a>
            </div>
            <nav className="kh-nav-links" aria-label="Primary">
              <a href="#showroom">{t("navShowroom")}</a>
              <a href="#projects">{t("navMyProjects")}</a>
              <a href="/e/sg-tengah-a" target="_blank" rel="noreferrer">
                {t("navGroupBuy")}
              </a>
              <a href="/factory">{t("navFactory")}</a>
              <a href="/help">{t("navHelp")}</a>
            </nav>
          </div>

          <div className="kh-nav-right">
            <LangSwitch lang={lang} onChange={setLang} />
            <AccountMenu
              loginMode="link"
              onAfterLogout={async () => {
                setHomes(null);
                await reloadHomes().catch((e) => setError(String(e)));
              }}
            />
            <a className="btn-pill primary small kh-nav-cta" href="/homes/new" onClick={(e) => openNewHome(e, t("navNewProject"))}>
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

        {/* Section 1: Dynamic Ambient Aurora + Blueprint Grid Split Hero (#FFFFFF band) */}
        <section className="kh-hero-band kh-hero-enhanced">
          {/* Living Ambient Aurora + Architectural Coordinate Grid + Laser Scan Line */}
          <div className="kh-hero-backdrop" aria-hidden="true">
            <span className="kh-hero-aurora kh-aurora-1" />
            <span className="kh-hero-aurora kh-aurora-2" />
            <span className="kh-hero-aurora kh-aurora-3" />
            <span className="kh-hero-grid-bg" />
            <span className="kh-hero-scanline" />
          </div>

          <div className="kh-container kh-hero-grid">
            <div className="kh-hero-copy">
              <span className="kh-eyebrow-pill kh-stagger kh-stagger-1">
                <KanshanLogo size={18} variant="badge" className="kh-eyebrow-logo" />
                <span className="kh-eyebrow-text">{t("heroEyebrow")}</span>
                <span className="kh-pill-shimmer" aria-hidden="true" />
              </span>

              <h1 className="kh-stagger kh-stagger-2">
                <span>{headlineParts.lead}</span>
                {headlineParts.accent && (
                  <>
                    {" "}
                    <span className="kh-headline-gradient">{headlineParts.accent}</span>
                  </>
                )}
              </h1>

              <p className="kh-hero-sub kh-stagger kh-stagger-3">{t("heroSubtitle")}</p>

              <div className="kh-hero-actions kh-stagger kh-stagger-4">
                <a
                  className="btn-pill primary large kh-cta-primary-glow"
                  href="/homes/new"
                  onClick={(e) => openNewHome(e, t("heroCtaPrimary"))}
                >
                  <Icon name="plus" size={16} />
                  <span>{t("heroCtaPrimary")}</span>
                  <span className="kh-cta-arrow" aria-hidden="true">
                    <Icon name="arrow" size={15} />
                  </span>
                </a>
                <button
                  type="button"
                  className="btn-pill dark large kh-cta-lift"
                  disabled={launching !== null}
                  onClick={() => void openHeroDemo()}
                >
                  <Icon name="cube" size={16} />
                  <span>{launching === "hero-demo" || launching === SHOWROOMS[0].id ? t("heroOpeningDemo") : t("heroCtaDemo")}</span>
                </button>
                {/* Demo Mode */}
                <button
                  type="button"
                  className="btn-pill ghost large kh-hero-demo-btn kh-cta-lift"
                  disabled={launching !== null}
                  data-testid="hero-guided-demo-btn"
                  onClick={() => void openGuidedDemo()}
                >
                  <svg width={14} height={14} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M7 4.8v14.4c0 .7.8 1.1 1.4.7l11.2-7.2a.85.85 0 0 0 0-1.4L8.4 4.1A.85.85 0 0 0 7 4.8z" />
                  </svg>
                  <span>{launching === "guided-demo" ? t("heroOpeningGuidedDemo") : t("heroCtaGuidedDemo")}</span>
                </button>
              </div>

              {/* S3 Quick-Try Entry & Popularity Award Funnel (Auth-gated edits preserved) */}
              <div className="s3-zhihu-quicktry-row kh-stagger kh-stagger-5">
                <button
                  type="button"
                  className="s3-zhihu-quicktry-pill"
                  disabled={launching !== null}
                  data-testid="hero-quick-try-btn"
                  onClick={() => void openGuidedDemo()}
                >
                  <span className="s3-zhihu-quicktry-text">
                    {launching === "guided-demo" ? QUICK_TRY_COPY.opening[lang] : QUICK_TRY_COPY.pill[lang]}
                  </span>
                  <span className="s3-zhihu-quicktry-arrow" aria-hidden="true">→</span>
                </button>
                <a
                  href={HACKATHON_S3_PLAZA_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="hackathon-s3-plaza-pill"
                  className="kh-plaza-pill"
                >
                  <span aria-hidden="true" style={{ color: "#0066FF" }}>★</span>
                  <span>{HACKATHON_PLAZA_COPY[lang]}</span>
                </a>
                <span className="s3-zhihu-quicktry-hint">{QUICK_TRY_COPY.hint[lang]}</span>
              </div>

              <div className="kh-hero-badges kh-stagger kh-stagger-5">
                <span>
                  <Icon name="plan" size={14} /> {t("heroBadge1")}
                </span>
                <span>
                  <Icon name="tour" size={14} /> {t("heroBadge2")}
                </span>
                <span>
                  <Icon name="download" size={14} /> {t("heroBadge3")}
                </span>
                <span>
                  <Icon name="wallet" size={14} /> {t("heroBadge4")}
                </span>
              </div>
            </div>

            {/* Right Column: Interactive Animated 3D Spatial Preview Stage + Mascot Companion + Metric Ticker */}
            <div className="kh-hero-media kh-stagger kh-stagger-3">
              <div className="kh-hero-stage">
                <div
                  className="kh-hero-frame kh-hero-frame-3d"
                  onPointerMove={handleStagePointerMove}
                  onPointerLeave={handleStagePointerLeave}
                  style={
                    reducedMotion
                      ? undefined
                      : {
                          transform: `perspective(1100px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                        }
                  }
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/showcase/hero-living.jpg"
                    alt={t("heroHeadline")}
                    className="kh-hero-img kh-ken-burns"
                  />
                  <div className="kh-hero-frame-vignette" aria-hidden="true" />
                  <span className="kh-reticle kh-reticle-tl" aria-hidden="true" />
                  <span className="kh-reticle kh-reticle-tr" aria-hidden="true" />
                  <span className="kh-reticle kh-reticle-bl" aria-hidden="true" />
                  <span className="kh-reticle kh-reticle-br" aria-hidden="true" />

                  {/* Top Floating Animated Telemetry Callout Pills */}
                  <div className="kh-hero-telemetry kh-telemetry-top">
                    {telemetry.slice(0, 2).map((pill, i) => (
                      <span
                        key={pill.text}
                        className={`kh-telemetry-pill kh-float-p${i + 1}`}
                      >
                        <i className={`kh-radar-dot ${pill.tone}`} aria-hidden="true" />
                        <span>{pill.text}</span>
                      </span>
                    ))}
                  </div>

                  {/* Bottom Floating Animated Telemetry Callout Pills */}
                  <div className="kh-hero-telemetry kh-telemetry-bottom">
                    {telemetry.slice(2).map((pill, i) => (
                      <span
                        key={pill.text}
                        className={`kh-telemetry-pill kh-float-p${i + 3}`}
                      >
                        <i className={`kh-radar-dot ${pill.tone}`} aria-hidden="true" />
                        <span>{pill.text}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Hero Official Animated 3D Liu Kanshan「刘看山」Companion + Live Cycling Speech Bubble */}
                <div className="kh-mascot-dock" data-testid="hero-mascot-dock">
                  <div className="kh-mascot-figure">
                    <KanshanMascot
                      variant="hero"
                      action={(["greet", "laptop", "sway"] as const)[speechIdx % 3] as KanshanAction}
                      hoverAction={speechIdx % 3 === 2 ? "ball" : "sway"}
                      size={96}
                      interactive
                      alt="知乎官方北极狐刘看山吉祥物"
                      onInteract={() => setSpeechIdx((prev) => (prev + 1) % speeches.length)}
                    />
                  </div>
                  <button
                    type="button"
                    className="kh-mascot-bubble"
                    data-testid="hero-mascot-speech"
                    onClick={() => setSpeechIdx((prev) => (prev + 1) % speeches.length)}
                  >
                    <div className="kh-mascot-bubble-head">
                      <span className="kh-mascot-name-pill">
                        <KanshanLogo size={14} variant="badge" />
                        <span>{MASCOT_ROLE_TAG[lang]}</span>
                      </span>
                      <span className="kh-mascot-dots" aria-hidden="true">
                        {speeches.map((_, i) => (
                          <i key={i} className={i === speechIdx ? "on" : undefined} />
                        ))}
                      </span>
                    </div>
                    <p key={`${lang}-${speechIdx}`} className="kh-mascot-speech-text">
                      {speeches[speechIdx]}
                    </p>
                  </button>
                </div>

                {/* Live Animated Metric Ticker Bar */}
                <div className="kh-metric-ticker" data-testid="hero-metric-ticker">
                  {HERO_METRICS.map((m, idx) => (
                    <div key={m.label.en} className="kh-metric-cell">
                      <strong className="kh-metric-num">
                        {metricVals[idx]}
                        <span>{m.suffix[lang]}</span>
                      </strong>
                      <small>{m.label[lang]}</small>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Infinite Smooth Feature Marquee Strip */}
        <section className="kh-marquee-band" aria-label="Core spatial features">
          <div className="kh-marquee-viewport">
            <div className="kh-marquee-track">
              {[0, 1].map((dup) => (
                <div key={dup} className="kh-marquee-group" aria-hidden={dup === 1 || undefined}>
                  {marqueeList.map((item) => (
                    <span key={`${dup}-${item}`} className="kh-marquee-item">
                      <KanshanLogo size={16} variant="mark" className="kh-marquee-logo" />
                      <span>{item}</span>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Interactive 5-Step Conversational Workflow Strip */}
        <section
          id="workflow"
          ref={workflowReveal.ref}
          className={`kh-band kh-band-white kh-workflow-band kh-reveal${workflowReveal.visible ? " is-visible" : ""}`}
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

        {/* Section 2: 3D Showroom Gallery (#F5F6F8 band) */}
        <section
          id="showroom"
          ref={showroomReveal.ref}
          className={`kh-band kh-band-muted kh-reveal${showroomReveal.visible ? " is-visible" : ""}`}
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
              {SHOWROOMS.map((sr, idx) => {
                const busy = launching === sr.id;
                return (
                  <article
                    key={sr.id}
                    className="kh-sr-card kh-reveal-card"
                    style={{ transitionDelay: `${idx * 80}ms` }}
                  >
                    <div className="kh-sr-cover">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={sr.image} alt={t(sr.titleKey)} className="kh-sr-img" loading="lazy" />
                      <span className="kh-sr-tag">{t(sr.tagKey)}</span>
                    </div>
                    <div className="kh-sr-body">
                      <h3>{t(sr.titleKey)}</h3>
                      <p className="kh-sr-meta">{t(sr.metaKey)}</p>
                      <button
                        type="button"
                        className="kh-sr-cta"
                        disabled={launching !== null}
                        onClick={() => void launchShowroom(sr)}
                      >
                        <span>{busy ? t("showroomOpening") : t("showroomOpenCta")}</span>
                        <span className="kh-sr-cta-arrow" aria-hidden="true">
                          <Icon name="arrow" size={15} />
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 2.5: Zhihu S3 4-API Ecosystem Insights Strip (#FFFFFF band) */}
        <ZhihuInsightsCard lang={lang} />

        {/* Section 3: My Projects (#FFFFFF band) */}
        <section id="projects" className="kh-band kh-band-white" aria-labelledby="homes-h">
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="homes-h">{homes && homes.length > 0 ? t("myHomes") : t("quickStartTitle")}</h2>
                <p>{t("homesLead")}</p>
              </div>
              <a className="btn-pill primary small" href="/homes/new" onClick={(e) => openNewHome(e, t("addHome"))}>
                <Icon name="plus" size={14} /> {t("addHome")}
              </a>
            </div>

            {!homes && !error && (
              <div className="kh-loading-row muted">
                <span className="kh-spinner" aria-hidden="true" />
                <span>{t("homeLoading")}</span>
              </div>
            )}

            {homes && homes.length === 0 && (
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
                  <a className="home-card add" href="/homes/new" onClick={(e) => openNewHome(e, t("addHome"))}>
                    <span className="add-icon">
                      <Icon name="plus" size={26} />
                    </span>
                    <b>{t("addHome")}</b>
                    <span>{t("dropPlanHint")}</span>
                  </a>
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

        {/* Section 4: Core Capabilities Strip (#F5F6F8 band) */}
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

      <footer className="kh-footer">
        <div className="kh-container kh-footer-inner">
          <span className="kh-footer-brand">
            <KanshanLogo size={24} variant="badge" animated />
            <b>{t("title")}</b>
            <span className="muted">· {t("tagline")}</span>
          </span>
          <div className="kh-footer-links">
            <a href="/help">{t("navHelp")}</a>
            <span className="muted">{t("demoData")}</span>
          </div>
        </div>
      </footer>
    </div>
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
