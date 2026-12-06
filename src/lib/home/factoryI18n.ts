// B2B Factory Portal & Online Quote Reply i18n dictionary (zh-Hans default, zh-Hant, en).
import type { Lang } from "./types";

export type B2bLang = "zh-Hans" | "zh-Hant" | "en";

export const B2B_LANG_OPTIONS: readonly { code: B2bLang; label: string }[] = [
  { code: "zh-Hans", label: "简体" },
  { code: "zh-Hant", label: "繁體" },
  { code: "en", label: "EN" },
] as const;

export function toB2bLang(lang: Lang | string | undefined): B2bLang {
  if (lang === "zh-Hant") return "zh-Hant";
  if (lang === "en") return "en";
  return "zh-Hans";
}

type Tri = Record<B2bLang, string>;

export const B2B_DICT = {
  // Brand & Gate
  portalBrandTitle: {
    "zh-Hans": "看山家装 · 佛山智能制造 B2B 工厂工作台",
    "zh-Hant": "看山家裝 · 佛山智能製造 B2B 工廠工作台",
    en: "KanShan Home · Foshan Smart Factory B2B Portal",
  },
  portalBrandSub: {
    "zh-Hans": "实名认证 · CNC 套料 MES · 看山工厂 AI 副驾 · 零业主 PII 隔离",
    "zh-Hant": "實名認證 · CNC 套料 MES · 看山工廠 AI 副駕 · 零業主 PII 隔離",
    en: "Verified B2B · CNC Nesting MES · Factory AI Copilot · Zero-PII Isolation",
  },
  backHome: { "zh-Hans": "返回业主首页", "zh-Hant": "返回業主首頁", en: "Back to Home" },
  backHomeShort: { "zh-Hans": "← 返回看山首页", "zh-Hant": "← 返回看山首頁", en: "← KanShan Home" },
  factoryLoginRegister: { "zh-Hans": "工厂登录 / 注册", "zh-Hant": "工廠登入 / 註冊", en: "Factory Sign In / Register" },
  signOut: { "zh-Hans": "退出登录", "zh-Hant": "登出", en: "Sign Out" },
  gateShield: {
    "zh-Hans": "最小信息隔离 · 仅授权佛山合作工厂可访问",
    "zh-Hant": "最小資訊隔離 · 僅授權佛山合作工廠可存取",
    en: "Minimal-Info Isolation · Authorized Foshan Partner Factories Only",
  },
  gateHeading: {
    "zh-Hans": "请登录佛山合作工厂账号",
    "zh-Hant": "請登入佛山合作工廠帳號",
    en: "Sign In to Foshan Partner Factory Portal",
  },
  gateDesc: {
    "zh-Hans": "佛山智能制造工作台集成国内/海外询价毛利试算、1220×2440 交互式 CNC 套料 MES、分楼层唛头打印与专属「看山工厂 AI 副驾」。",
    "zh-Hant": "佛山智能製造工作台整合國內/海外詢價毛利試算、1220×2440 互動式 CNC 套料 MES、分樓層嘜頭列印與專屬「看山工廠 AI 副駕」。",
    en: "Unified Foshan MES portal with domestic & export RFQ margin modeling, interactive 1220×2440 CNC nesting, floor-coded crate labels, and Factory AI Copilot.",
  },
  gatePrimaryCta: {
    "zh-Hans": "前往工厂登录 / 新厂入驻注册 →",
    "zh-Hant": "前往工廠登入 / 新廠入駐註冊 →",
    en: "Go to Factory Login / Onboarding →",
  },
  piiShieldShort: {
    "zh-Hans": "最小信息隔离 · 零业主 PII",
    "zh-Hant": "最小資訊隔離 · 零業主 PII",
    en: "Strict B2B Isolation · Zero PII",
  },

  // Sidebar & Navigation Tabs (P2-2 neutral domestic + export copy)
  navOverview: { "zh-Hans": "总览驾驶舱", "zh-Hant": "總覽駕駛艙", en: "Overview Cockpit" },
  navRfqs: { "zh-Hans": "询价与同盘拼单", "zh-Hant": "詢價與同盤拼單", en: "RFQs & Group Orders" },
  navOrders: { "zh-Hans": "智能拆单与排产 MES", "zh-Hant": "智能拆單與排產 MES", en: "CNC Nesting & MES" },
  navTeam: { "zh-Hans": "成员与权限 RBAC", "zh-Hant": "成員與權限 RBAC", en: "Team & RBAC" },
  navProfile: { "zh-Hans": "工厂档案与口碑", "zh-Hant": "工廠檔案與口碑", en: "Factory Profile" },

  // Section Titles & Subtitles
  secOverviewTitle: { "zh-Hans": "总览驾驶舱", "zh-Hant": "總覽駕駛艙", en: "Overview Cockpit" },
  secOverviewSub: {
    "zh-Hans": "实时产能利用率、紧急交期倒计时与国内/海外订单分布",
    "zh-Hant": "即時產能利用率、緊急交期倒數與國內/海外訂單分佈",
    en: "Live capacity utilization, urgent lead-time alerts & domestic/export order distribution",
  },
  secRfqsTitle: { "zh-Hans": "询价单与同楼盘拼单", "zh-Hant": "詢價單與同樓盤拼單", en: "RFQs & Estate Group Orders" },
  secRfqsSub: {
    "zh-Hans": "Master-Detail 核价台 · 统一算板毛利试算 · 一键转入排产订单",
    "zh-Hant": "Master-Detail 核價台 · 統一算板毛利試算 · 一鍵轉入排產訂單",
    en: "Master-detail quoting · Unified board-sheet margin model · 1-click convert to MES",
  },
  secOrdersTitle: { "zh-Hans": "智能拆单与排产 MES", "zh-Hant": "智能拆單與排產 MES", en: "Smart Cutlist & Production MES" },
  secOrdersSub: {
    "zh-Hans": "1220×2440 分材厚 CNC 套料检视 · 装车/装柜测算 · 6 阶段审计与质检拍照回传",
    "zh-Hant": "1220×2440 分材厚 CNC 套料檢視 · 裝車/裝櫃測算 · 6 階段審計與質檢拍照回傳",
    en: "Material-grouped 1220×2440 CNC nesting · Truck/container loading · 6-stage MES & QC photo sync",
  },
  secTeamTitle: { "zh-Hans": "成员与三角色权限（RBAC）", "zh-Hant": "成員與三角色權限（RBAC）", en: "Members & 3-Role RBAC" },
  secTeamSub: {
    "zh-Hans": "最小权限分权协作与最后一位在职厂长保护",
    "zh-Hant": "最小權限分權協作與最後一位在職廠長保護",
    en: "Least-privilege collaboration with last active owner protection",
  },
  secProfileTitle: { "zh-Hans": "工厂档案与业主口碑", "zh-Hant": "工廠檔案與業主口碑", en: "Factory Profile & Reviews" },
  secProfileSub: {
    "zh-Hans": "板材环保认证、接单目录路由、配送/口岸产能与匿名验收评价",
    "zh-Hant": "板材環保認證、接單目錄路由、配送/口岸產能與匿名驗收評價",
    en: "Eco certifications, catalog routing keys, domestic/export capacity & anonymous buyer reviews",
  },

  // Topbar actions
  refreshBtn: { "zh-Hans": "↻ 刷新", "zh-Hant": "↻ 重新整理", en: "↻ Refresh" },
  refreshingBtn: { "zh-Hans": "同步中…", "zh-Hant": "同步中…", en: "Syncing…" },
  zhihuDraftBtn: { "zh-Hans": "✍ 生成知乎案例复盘草稿", "zh-Hant": "✍ 生成知乎案例復盤草稿", en: "✍ Case Study Draft" },
  aiCopilotBtn: { "zh-Hans": "✨ 工厂 AI 副驾", "zh-Hant": "✨ 工廠 AI 副駕", en: "✨ Factory AI Copilot" },
  lastSyncPrefix: { "zh-Hans": "上次同步", "zh-Hant": "上次同步", en: "Synced" },

  // KPI cards (P2-2 neutral)
  kpiPendingRfq: { "zh-Hans": "待回价询价单", "zh-Hant": "待回價詢價單", en: "Pending RFQs" },
  kpiActiveOrders: { "zh-Hans": "进行中排产订单", "zh-Hant": "進行中排產訂單", en: "Active MES Orders" },
  kpiAvgUtil: { "zh-Hans": "本月板材平均利用率", "zh-Hant": "本月板材平均利用率", en: "Avg Board Utilization" },
  kpiGroupPool: { "zh-Hans": "同盘拼单池总货值", "zh-Hant": "同盤拼單池總貨值", en: "Group Order Pool Value" },

  // AI Banner & RFQ Queue
  aiBannerBadge: {
    "zh-Hans": "✨ 看山工厂 AI 副驾 · 确定性算料核价",
    "zh-Hant": "✨ 看山工廠 AI 副駕 · 確定性算料核價",
    en: "✨ Factory AI Copilot · Deterministic BOM & Quoting",
  },
  aiBannerTitle: {
    "zh-Hans": "把国内/海外复杂单变成佛山车间一眼看懂的防返工工艺与高毛利报价",
    "zh-Hant": "把國內/海外複雜單變成佛山車間一眼看懂的防返工工藝與高毛利報價",
    en: "Turn complex domestic & export specs into rework-free workshop checklists and tiered quotes",
  },
  aiBannerOpen: { "zh-Hans": "打开完整副驾对话 →", "zh-Hant": "開啟完整副駕對話 →", en: "Open AI Copilot →" },
  aiQuickAudit: { "zh-Hans": "🔍 国内/海外审单防返工", "zh-Hant": "🔍 國內/海外審單防返工", en: "🔍 Audit Order Risks" },
  aiQuickQuote: { "zh-Hans": "💰 25% 毛利三档阶梯价", "zh-Hant": "💰 25% 毛利三檔階梯價", en: "💰 25% Margin Tiered Quote" },
  rfqListHeading: { "zh-Hans": "询价单列表", "zh-Hant": "詢價單列表", en: "RFQ Queue" },
  rfqListHint: { "zh-Hans": "点击切换右侧核价台", "zh-Hant": "點擊切換右側核價台", en: "Click to inspect & quote" },
  exportCsv: { "zh-Hans": "导出 CSV", "zh-Hant": "匯出 CSV", en: "Export CSV" },
  statusAll: { "zh-Hans": "全部", "zh-Hant": "全部", en: "All" },
  statusNew: { "zh-Hans": "待回价", "zh-Hant": "待回價", en: "New" },
  statusQuoted: { "zh-Hans": "已回价", "zh-Hant": "已回價", en: "Quoted" },
  statusAccepted: { "zh-Hans": "已采用", "zh-Hant": "已採用", en: "Accepted" },
  statusUrgent: { "zh-Hans": "交期急", "zh-Hant": "交期急", en: "Urgent" },
  allDests: { "zh-Hans": "全部目的地", "zh-Hant": "全部目的地", en: "All Destinations" },
  searchRfqPlaceholder: { "zh-Hans": "搜单号 / 楼盘 / 型号", "zh-Hant": "搜單號 / 樓盤 / 型號", en: "Search RFQ / Estate / SKU" },

  // FactoryReply (/q/[token])
  replyKicker: { "zh-Hans": "看山家装 · 工厂在线回价", "zh-Hant": "看山家裝 · 工廠線上回價", en: "KanShan Home · Factory Online Quote Reply" },
  replyHeading: { "zh-Hans": "逐项报价（人民币元，单价）", "zh-Hant": "逐項報價（人民幣元，單價）", en: "Line-Item Quote (CNY Unit Price)" },
  replyFillTargets: { "zh-Hans": "按参考价填入", "zh-Hant": "按參考價填入", en: "Fill Reference Prices" },
  replyApplyTpl: { "zh-Hans": "套用本厂常用条款", "zh-Hant": "套用本廠常用條款", en: "Apply Saved Terms" },
  replySubmit: { "zh-Hans": "提交报价", "zh-Hant": "提交報價", en: "Submit Quote" },
  replySubmitting: { "zh-Hans": "提交中…", "zh-Hant": "提交中…", en: "Submitting…" },
  replyReqHeading: { "zh-Hans": "询价要求", "zh-Hant": "詢價要求", en: "RFQ Requirements" },
  replyEcoGrade: { "zh-Hans": "板材环保等级", "zh-Hant": "板材環保等級", en: "Board Eco Grade" },
  replyEcoReport: { "zh-Hans": "CMA / SGS 检测报告号", "zh-Hant": "CMA / SGS 檢測報告號", en: "CMA / SGS Test Report No." },
  replyGoLogin: { "zh-Hans": "前往工厂账号登录 →", "zh-Hant": "前往工廠帳號登入 →", en: "Sign In as Factory →" },
} satisfies Record<string, Tri>;

export type B2bKey = keyof typeof B2B_DICT;

export const FACTORY_REVIEW_TAG_LABELS: Record<
  "onTime" | "goodPack" | "asDescribed" | "responsive" | "fairPrice",
  Tri
> = {
  onTime: { "zh-Hans": "货期准", "zh-Hant": "貨期準", en: "On-time delivery" },
  goodPack: { "zh-Hans": "包装好", "zh-Hant": "包裝好", en: "Good packaging" },
  asDescribed: { "zh-Hans": "货对板", "zh-Hant": "貨對板", en: "As described" },
  responsive: { "zh-Hans": "沟通顺畅", "zh-Hant": "溝通順暢", en: "Responsive" },
  fairPrice: { "zh-Hans": "价格实在", "zh-Hant": "價格實在", en: "Fair price" },
};

export function b2bT(lang: Lang | B2bLang | undefined, key: B2bKey): string {
  return B2B_DICT[key][toB2bLang(lang)];
}
