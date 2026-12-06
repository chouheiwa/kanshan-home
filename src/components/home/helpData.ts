import type { Lang } from "@/lib/home/types";
import type { IconName } from "./ui";

export type HelpCategoryId = "all" | "plan" | "style" | "decor" | "cabinets" | "lighting" | "budget";

export type LocalizedText = Record<Lang, string>;

export type HelpStepItem = {
  step: string;
  icon: IconName;
  title: LocalizedText;
  desc: LocalizedText;
  pathHint: LocalizedText;
};

export type HelpCategoryItem = {
  id: HelpCategoryId;
  icon: IconName;
  label: LocalizedText;
};

export type HelpFeatureItem = {
  id: string;
  category: Exclude<HelpCategoryId, "all">;
  icon: IconName;
  title: LocalizedText;
  where: LocalizedText;
  desc: LocalizedText;
  tags: readonly LocalizedText[];
};

export type HelpPromptItem = {
  id: string;
  category: Exclude<HelpCategoryId, "all">;
  badge: LocalizedText;
  title: LocalizedText;
  prompt: LocalizedText;
};

export type HelpFaqItem = {
  id: string;
  question: LocalizedText;
  answer: LocalizedText;
};

/** Normalize help search text: case-insensitive, whitespace-agnostic, and CJK shape aliases (L形 ↔ L型, U形 ↔ U型). */
export function normalizeHelpSearchText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/([lu])形/g, "$1型");
}

/** Match a query against a card haystack supporting both compact space-stripped phrases and multi-token queries. */
export function matchesHelpQuery(haystackRaw: string, queryRaw: string): boolean {
  const compactQ = normalizeHelpSearchText(queryRaw);
  if (!compactQ) return true;
  const compactH = normalizeHelpSearchText(haystackRaw);
  if (compactH.includes(compactQ)) return true;
  const tokens = queryRaw
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((tok) => normalizeHelpSearchText(tok))
    .filter(Boolean);
  return tokens.length > 1 && tokens.every((tok) => compactH.includes(tok));
}

export function filterHelpFeatures(
  query: string,
  category: HelpCategoryId,
  lang: Lang,
): readonly HelpFeatureItem[] {
  return HELP_FEATURES.filter((feat) => {
    if (category !== "all" && feat.category !== category) return false;
    if (!query.trim()) return true;
    const haystack = [
      feat.title[lang],
      feat.title.en,
      feat.title["zh-Hans"],
      feat.title["zh-Hant"],
      feat.where[lang],
      feat.desc[lang],
      feat.desc.en,
      feat.desc["zh-Hans"],
      feat.desc["zh-Hant"],
      ...feat.tags.flatMap((tag) => [tag[lang], tag.en, tag["zh-Hans"], tag["zh-Hant"]]),
    ].join(" ");
    return matchesHelpQuery(haystack, query);
  });
}

export const HELP_STEPS: readonly HelpStepItem[] = [
  {
    step: "01",
    icon: "upload",
    title: {
      en: "Import or Pick a Showroom Plan",
      "zh-Hans": "导入或选样板户型",
      "zh-Hant": "匯入或選示範戶型",
      ja: "間取り読込・テンプレート選択",
    },
    desc: {
      en: "Create a home in 30 seconds on /homes/new: upload a JPG/PNG/WebP/PDF/DXF floor plan with AI auto-filtering of outdoor areas and 1-click scale calibration, or open a 3D Showroom template immediately.",
      "zh-Hans": "30 秒极简建房：上传开发商 PDF / 拍图 / DXF 户型图，AI 智能识图自动过滤户外区并支持一键标定比例尺；或直接从首页 3D 样板间秒开体验。",
      "zh-Hant": "30 秒極簡建房：上傳發展商 PDF / 拍圖 / DXF 戶型圖，AI 智能識圖自動過濾戶外區並支援一鍵標定比例尺；或直接從首頁 3D 示範單位秒開體驗。",
      ja: "30秒で新規作成：PDF・写真・DXF図面を取り込み、AIが屋外エリアを自動除外＆縮尺校正。公式3Dショールームからもすぐ始められます。",
    },
    pathHint: {
      en: "Home → New Project / 3D Showroom",
      "zh-Hans": "首页 → 新建项目 / 精选 3D 样板间",
      "zh-Hant": "首頁 → 新建項目 / 精選 3D 示範單位",
      ja: "ホーム → 新規作成 / 3Dショールーム",
    },
  },
  {
    step: "02",
    icon: "layers",
    title: {
      en: "One-Click Style & Hard-Decor Customizing",
      "zh-Hans": "一键换装与硬装定制",
      "zh-Hant": "一鍵換裝與硬裝訂造",
      ja: "ワンクリック着せ替え＆内装設計",
    },
    desc: {
      en: "Swap whole-home styles in the sandbox, paint single walls or chevron/herringbone floors with Material Brush, drag walls freely, design growable kids' rooms & pet-friendly zones, and configure parametric wardrobes.",
      "zh-Hans": "在风格沙盒一键换装，用单面材质刷涂网红色号或铺法式鱼骨拼、自由改墙，配置 0–18 岁成长儿童房、宠物友好设备与一门到顶全屋定制柜。",
      "zh-Hant": "在風格沙盒一鍵換裝，用單面材質刷塗網紅色號或鋪法式魚骨拼、自由改牆，配置 0–18 歲成長兒童房、寵物友好設備與一門到頂全屋訂造櫃。",
      ja: "テーマ一括切替、単面マテリアルブラシ（ヘリンボーン対応）、自由壁編集、成長型子ども部屋＆ペット共生、造作収納を3D即時プレビューで調整。",
    },
    pathHint: {
      en: "Left Rail → Style / Finishes / Cabinets",
      "zh-Hans": "左轨 → 风格换装 / 硬装门窗 / 定制柜",
      "zh-Hant": "左軌 → 風格換裝 / 硬裝門窗 / 訂造櫃",
      ja: "左レール → スタイル / 内装・窓 / 造作収納",
    },
  },
  {
    step: "03",
    icon: "shield",
    title: {
      en: "Lock Transparent Budget & Audit Pitfalls",
      "zh-Hans": "算清预算与报价避坑",
      "zh-Hant": "算清預算與報價避坑",
      ja: "透明予算の確定＆見積リスク監査",
    },
    desc: {
      en: "Track the unified 4-bucket budget ledger, inspect site-grade 3D MEP X-ray & central AC/ERV, measure 4-way clearance with laser rulers, audit contractor quotes and manage construction in the Site & Cost Command Center.",
      "zh-Hans": "顶部实时联动 4 大块整屋总账，开启样板工地级 3D 水电 X 光与空调新风、激光测距查过道净空，核查报价避坑，并在施工控费指挥台管甘特图、拍照验收与 12 大项记账。",
      "zh-Hant": "頂部即時聯動 4 大塊整屋總賬，開啟樣板工地級 3D 水電 X 光與冷氣新風、雷射測距查過道淨空，核查報價避坑，並在施工控費指揮台管甘特圖、拍照驗收與 12 大項記賬。",
      ja: "統一予算台帳をリアルタイム連動。現場品質の3D設備X線・空調換気、レーザー距離計測、見積リスク監査、10工程ガント・写真検査・会計まで一元管理。",
    },
    pathHint: {
      en: "Top Budget Pill / Left Rail → Budget",
      "zh-Hans": "顶栏预算胶囊 / 左轨 → 预算避坑",
      "zh-Hant": "頂欄預算膠囊 / 左軌 → 預算避坑",
      ja: "上部予算ピル / 左レール → 予算・監査",
    },
  },
  {
    step: "04",
    icon: "download",
    title: {
      en: "Share 720° Tour & Export 6-Sheet CAD Pack",
      "zh-Hans": "720° 分享与 6 联施工图交付",
      "zh-Hant": "720° 分享與 6 聯施工圖交付",
      ja: "720°共有＆6面施工図セット納品",
    },
    desc: {
      en: "Walk every room in 720° tour, generate cloud GPU 1:1 photoreal renders, send a read-only privacy link to family for votes, and export 6-sheet PDF/DXF drawings plus Foshan direct factory RFQs.",
      "zh-Hans": "在 720° 热点漫游里逐房巡检并生成云端 GPU 电影级 1:1 实景图，发只读链接让家人投票批注，一键导出 6 联施工图 (PDF/DXF) 和佛山源头工厂直采询价单。",
      "zh-Hant": "在 720° 熱點漫遊裡逐房巡檢並生成雲端 GPU 電影級 1:1 實景圖，發唯讀連結讓家人投票批註，一鍵匯出 6 聯施工圖 (PDF/DXF) 和佛山源頭工廠直採詢價單。",
      ja: "720°ツアーで各室を確認し、クラウドGPU 1:1フォトリアル描画を生成。家族向け閲覧専用リンクの共有、6面施工図(PDF/DXF)と仏山工場見積依頼書を一括出力。",
    },
    pathHint: {
      en: "Topbar → 720° Tour / Deliver & Export",
      "zh-Hans": "顶栏 → 720° 漫游 / 右上角 交付与导出",
      "zh-Hant": "頂欄 → 720° 漫遊 / 右上角 交付與匯出",
      ja: "上部バー → 720°ツアー / 納品・出力",
    },
  },
];

export const HELP_CATEGORIES: readonly HelpCategoryItem[] = [
  {
    id: "all",
    icon: "spark",
    label: { en: "All", "zh-Hans": "全部", "zh-Hant": "全部", ja: "すべて" },
  },
  {
    id: "plan",
    icon: "plan",
    label: { en: "Plan & MEP", "zh-Hans": "户型与水电", "zh-Hant": "戶型與水電", ja: "間取り・設備" },
  },
  {
    id: "style",
    icon: "palette",
    label: { en: "Style & Swap", "zh-Hans": "风格与换装", "zh-Hant": "風格與換裝", ja: "スタイル・家具" },
  },
  {
    id: "decor",
    icon: "layers",
    label: { en: "Finishes & Openings", "zh-Hans": "硬装与门窗", "zh-Hant": "硬裝與門窗", ja: "内装・窓・多層" },
  },
  {
    id: "cabinets",
    icon: "cabinet",
    label: { en: "Custom Cabinets", "zh-Hans": "全屋定制柜", "zh-Hant": "全屋訂造櫃", ja: "造作収納" },
  },
  {
    id: "lighting",
    icon: "sun",
    label: { en: "Lighting & 720° Tour", "zh-Hans": "光影与 720° 漫游", "zh-Hant": "光影與 720° 漫遊", ja: "照明・720°ツアー" },
  },
  {
    id: "budget",
    icon: "wallet",
    label: { en: "Budget, Audit & Delivery", "zh-Hans": "预算避坑与交付", "zh-Hant": "預算避坑與交付", ja: "予算・監査・納品" },
  },
];

export const HELP_FEATURES: readonly HelpFeatureItem[] = [
  // Plan & MEP
  {
    id: "floorplan-import",
    category: "plan",
    icon: "upload",
    title: {
      en: "30-Second Onboarding, AI Floorplan Recognition & Auto Outdoor Filtering",
      "zh-Hans": "30 秒极简建房、AI 户型识图（自动过滤户外区）与比例尺标定",
      "zh-Hant": "30 秒極簡建房、AI 戶型識圖（自動過濾戶外區）與比例尺標定",
      ja: "30秒新規作成・AI間取り認識（屋外自動除外）＆縮尺校正",
    },
    where: {
      en: "Navbar → New Project (/homes/new) / Left Rail → Plan & MEP → Walls & Plan",
      "zh-Hans": "顶栏 → 新建项目 (/homes/new) / 左轨 → 户型水电 → 户型墙体",
      "zh-Hant": "頂欄 → 新建項目 (/homes/new) / 左軌 → 戶型水電 → 戶型牆體",
      ja: "上部 → 新規作成 (/homes/new) / 左レール → 間取・設備 → 間取・壁",
    },
    desc: {
      en: "Upload a developer JPG/PNG/WebP/PDF or CAD DXF floor plan in one step: dual-engine AI automatically filters outdoor courtyards/corridors/foliage by default, extrudes 2D walls into 3D, locks true scale from a known wall, and sets compass north.",
      "zh-Hans": "一步上传开发商 JPG / PNG / WebP / PDF 或 CAD DXF 户型图，双引擎 AI 识图默认自动过滤户外庭院、走廊与绿植干扰，一键将 2D 蓝图拉起为 3D 空间，标定任意墙长即可锁定真实比例尺与正北朝向。",
      "zh-Hant": "一步上傳發展商 JPG / PNG / WebP / PDF 或 CAD DXF 戶型圖，雙引擎 AI 識圖預設自動過濾戶外庭院、走廊與綠植干擾，一鍵將 2D 藍圖拉起為 3D 空間，標定任意牆長即可鎖定真實比例尺與正北朝向。",
      ja: "JPG/PNG/WebP/PDF・DXF図面を1ステップで取込。デュアルエンジンAIが庭・共用廊下・植栽など屋外エリアをデフォルト除外し、2Dから3Dへ立ち上げ、既知の壁長で実寸校正と方位設定まで完了します。",
    },
    tags: [
      { en: "Auto Outdoor Filter", "zh-Hans": "自动过滤户外区", "zh-Hant": "自動過濾戶外區", ja: "屋外エリア自動除外" },
      { en: "JPG / WebP / PDF / DXF", "zh-Hans": "JPG/WebP/PDF/DXF", "zh-Hant": "JPG/WebP/PDF/DXF", ja: "JPG/WebP/PDF/DXF" },
      { en: "30s Scale & 3D Build", "zh-Hans": "30 秒建房与标尺", "zh-Hant": "30 秒建房與標尺", ja: "30秒作成・縮尺校正" },
    ],
  },
  {
    id: "mep-design",
    category: "plan",
    icon: "bolt",
    title: {
      en: "5-Region Electrical, Plumbing, Floor Heating & 3D Central AC / ERV",
      "zh-Hans": "5 地规范强弱电、给排水、全屋地暖与空调新风 3D",
      "zh-Hant": "5 地規範強弱電、給排水、全屋地暖與冷氣新風 3D",
      ja: "5地域規格の電気回路・給排水・床暖房＆中央空調/換気3D",
    },
    where: {
      en: "Left Rail → Plan & MEP → Origins / MEP Design",
      "zh-Hans": "左轨 → 户型水电 → 水电标点 / 水电电路",
      "zh-Hant": "左軌 → 戶型水電 → 水電標點 / 水電電路",
      ja: "左レール → 間取・設備 → 設備起点 / 電気・配管",
    },
    desc: {
      en: "Place panels and risers once to generate breaker circuits, cold/hot plumbing, hydronic floor heating and 3D central AC/ERV ducts — with manual point editing, dual-control switches, gas/appliance reserves and a contractor handover sheet.",
      "zh-Hans": "标出强电箱、入户水阀与立管后，按 5 地电压与施工规范自动生成照明/空调/厨卫回路、冷热水管、地暖盘管与 3D 中央空调/新风管路，支持手动增删改点位、双控开关、燃气家电预留与水电交底单。",
      "zh-Hant": "標出強電箱、入戶水閥與立管後，按 5 地電壓與施工規範自動生成照明/冷氣/廚衛迴路、冷熱水管、地暖盤管與 3D 中央冷氣/新風管路，支援手動增刪改點位、雙控開關與水電交底單。",
      ja: "分電盤・給排水の起点を指定すると5地域の基準に沿った回路・給排水・床暖・3D中央空調/換気ダクトを自動生成。手動点位編集・両切スイッチ・ガス/家電予備・施工引渡表まで完結します。",
    },
    tags: [
      { en: "Central AC & ERV 3D", "zh-Hans": "空调新风 3D", "zh-Hant": "冷氣新風 3D", ja: "中央空調・換気3D" },
      { en: "Manual Point Editor", "zh-Hans": "手动点位与双控", "zh-Hant": "手動點位與雙控", ja: "手動点位・両切" },
      { en: "MEP Handover Sheet", "zh-Hans": "水电交底单", "zh-Hant": "水電交底單", ja: "設備施工引渡表" },
    ],
  },
  {
    id: "xray-cutaway",
    category: "plan",
    icon: "cutaway",
    title: {
      en: "Site-Grade 3D Raw MEP X-Ray, Parallel Conduits & Circuit Isolation",
      "zh-Hans": "样板工地级 3D 水电毛坯 X 光、平行管线与单回路隔离",
      "zh-Hant": "樣板工地級 3D 水電毛坯 X 光、平行管線與單迴路隔離",
      ja: "現場品質3D設備スケルトンX線・平行配管＆単一回路ハイライト",
    },
    where: {
      en: "Canvas Bottom Bar → ⚡ X-Ray / ◫ Cutaway",
      "zh-Hans": "画布底部工具栏 → ⚡ 水电 X 光 / ◫ 墙体剖切",
      "zh-Hant": "畫布底部工具列 → ⚡ 水電 X 光 / ◫ 牆體剖切",
      ja: "キャンバス下部バー → ⚡ 設備X線 / ◫ 壁断面",
    },
    desc: {
      en: "Switch into raw bare-shell X-Ray mode to inspect color-coded parallel power/data/water/heating conduits at true pipe diameters, toggle height rulers, and isolate any single circuit with spec cards so contractors never drill into buried lines.",
      "zh-Hans": "一键切入毛坯 X 光模式，以真实管径与红蓝黄工艺配色透视平行强弱电管、冷热水与地暖管路，支持离地高度标尺、单回路隔离查看规格卡与墙体剖切，装修打孔与水电验收不再盲猜。",
      "zh-Hant": "一鍵切入毛坯 X 光模式，以真實管徑與紅藍黃工藝配色透視平行強弱電管、冷熱水與地暖管路，支援離地高度標尺、單迴路隔離查看規格卡與牆體剖切，裝修鑽孔與水電驗收不再盲猜。",
      ja: "スケルトンX線モードで実管径・色分けされた平行電気/弱電/給排水/床暖ルートを透視確認。高さスケールや単一回路分離スペック表示により、施工時の配管破損を防ぎます。",
    },
    tags: [
      { en: "Raw Shell X-Ray", "zh-Hans": "毛坯 X 光透视", "zh-Hant": "毛坯 X 光透視", ja: "スケルトンX線" },
      { en: "Circuit Isolation", "zh-Hans": "单回路隔离", "zh-Hant": "單迴路隔離", ja: "単一回路分離" },
      { en: "Height Ruler & Cutaway", "zh-Hans": "高度标尺与剖切", "zh-Hant": "高度標尺與剖切", ja: "高さ表示・壁断面" },
    ],
  },
  {
    id: "access-clearance",
    category: "plan",
    icon: "home",
    title: {
      en: "Delivery Lift Audit & 90cm Accessibility Check",
      "zh-Hans": "电梯楼梯入户核验与无障碍净空体检",
      "zh-Hant": "電梯樓梯入戶核驗與無障礙淨空體檢",
      ja: "搬入経路チェック＆車椅子90cm有効幅監査",
    },
    where: {
      en: "Left Rail → Plan & MEP → Delivery & Budget → Audit",
      "zh-Hans": "左轨 → 户型水电 → 入户设置 / 预算避坑 → 避坑",
      "zh-Hant": "左軌 → 戶型水電 → 入戶設定 / 預算避坑 → 避坑",
      ja: "左レール → 間取・設備 → 搬入条件 / 予算 → 監査",
    },
    desc: {
      en: "Enter elevator cab, stairwell turn and front-door dimensions plus household profile (elderly, stroller, wheelchair) to flag oversized sofas or tight corridors early.",
      "zh-Hans": "填写电梯轿厢、楼梯转角和入户门尺寸，勾选老人 / 婴儿车 / 轮椅成员后，自动预警进不了电梯的大件沙发与过窄通道。",
      "zh-Hant": "填寫電梯轎廂、樓梯轉角和入戶門尺寸，勾選長者 / 嬰兒車 / 輪椅成員後，自動預警進不了電梯的大件梳化與過窄通道。",
      ja: "エレベーター内寸・玄関幅・家族構成（車椅子やベビーカー等）を登録し、搬入不可や通路幅不足を自動警告します。",
    },
    tags: [
      { en: "90cm Wheelchair Clearance", "zh-Hans": "90cm 轮椅净空", "zh-Hant": "90cm 輪椅淨空", ja: "90cm車椅子幅" },
      { en: "Lift & Door Fit", "zh-Hans": "电梯入户校验", "zh-Hant": "電梯入戶校驗", ja: "搬入サイズ検証" },
      { en: "Household Profile", "zh-Hans": "家庭成员画像", "zh-Hant": "家庭成員畫像", ja: "家族プロフィール" },
    ],
  },
  {
    id: "renovation-demolition",
    category: "plan",
    icon: "layers",
    title: {
      en: "Red/Blue Wall Demolition, Arches/Niches & Estate Floorplan Library",
      "zh-Hans": "红蓝拆砌墙（承重墙锁）、结构造型与小区户型库",
      "zh-Hant": "紅藍拆砌牆（承重牆鎖）、結構造型與屋苑戶型庫",
      ja: "赤青解体・新設壁（耐力壁ロック）、アーチ・ニッチ＆物件間取り庫",
    },
    where: {
      en: "Left Rail → Plan & MEP → Demolition & Shapes / New Home",
      "zh-Hans": "左轨 → 户型水电 → 拆改造型 / 新建项目小区户型库",
      "zh-Hant": "左軌 → 戶型水電 → 拆改造型 / 新建項目屋苑戶型庫",
      ja: "左レール → 間取・設備 → 解体・造作 / 新規作成ライブラリ",
    },
    desc: {
      en: "Plan red demolished walls and blue new partitions with a strict load-bearing safety lock, add columns, kitchen flues, arches, recessed LED niches, floor borders & 48V magnetic tracks, or pick from 18 searchable estate layouts synced straight to 3D and Sheet 01 drawings.",
      "zh-Hans": "红蓝图直观规划拆墙与新砌隔断（内置承重墙防误拆安全锁），自由添加结构柱、烟道、包立管、拱门、灯带壁龛、波打线与 48V 磁吸轨道，并内置 18 套可检索热门小区户型库，实时同步 3D 视图与 01 号拆改施工图。",
      "zh-Hant": "紅藍圖直觀規劃拆牆與新砌隔斷（內置承重牆防誤拆安全鎖），自由添加結構柱、煙道、包立管、拱門、燈帶壁龕、波打線與 48V 磁吸軌道，並內置 18 套可檢索熱門屋苑戶型庫，即時同步 3D 視圖與 01 號拆改施工圖。",
      ja: "耐力壁の誤解体防止ロック付きで赤（解体）・青（新設）壁を計画。柱・ダクト・アーチ・間接照明ニッチ・床ボーダー・48Vマグネットレール、さらに18種類の検索可能物件間取りを3Dと施工図Sheet 01へ即時反映。",
    },
    tags: [
      { en: "Load-Bearing Lock", "zh-Hans": "承重墙安全锁", "zh-Hant": "承重牆安全鎖", ja: "耐力壁安全ロック" },
      { en: "Arches & Niches", "zh-Hans": "拱门/壁龛/烟道", "zh-Hant": "拱門/壁龕/煙道", ja: "アーチ・ニッチ" },
      { en: "18 Estate Layouts", "zh-Hans": "18 套小区户型库", "zh-Hant": "18 套屋苑戶型庫", ja: "18物件間取り庫" },
    ],
  },

  // Style & Swap
  {
    id: "theme-sandbox",
    category: "style",
    icon: "spark",
    title: {
      en: "Whole-Home Style Sandbox & Instant Repricing",
      "zh-Hans": "整屋风格沙盒一键换装与预算联动",
      "zh-Hant": "整屋風格沙盒一鍵換裝與預算聯動",
      ja: "全室スタイルサンドボックス＆即時再見積",
    },
    where: {
      en: "Left Rail → Style → Themes & Budget",
      "zh-Hans": "左轨 → 风格换装 → 整屋换装",
      "zh-Hant": "左軌 → 風格換裝 → 整屋換裝",
      ja: "左レール → スタイル → テーマ切替",
    },
    desc: {
      en: "Test Cream Wood, Modern Minimal, Japandi or Light French across floors, walls, tiles, cabinets and furniture in one click — see the exact cost delta before saving.",
      "zh-Hans": "一键试穿原木奶油、现代极简、日式原木或轻法风格，同步联动墙地砖、定制柜与家具并实时对比差价，支持多方案 A/B 切换。",
      "zh-Hant": "一鍵試穿原木奶油、現代極簡、日式原木或輕法風格，同步聯動牆地磚、訂造櫃與傢俬並即時對比差價，支援多方案 A/B 切換。",
      ja: "クリームウッドやモダンミニマルなどの全室テーマを一括切替。床・壁・収納・家具の合計差額を比較して適用できます。",
    },
    tags: [
      { en: "1-Click Whole-Home Swap", "zh-Hans": "一键整屋换装", "zh-Hant": "一鍵整屋換裝", ja: "一括テーマ切替" },
      { en: "Live Cost Delta", "zh-Hans": "实时差价对比", "zh-Hant": "即時差價對比", ja: "差額リアルタイム試算" },
      { en: "Multi-Plan A/B", "zh-Hans": "A/B 方案对比", "zh-Hant": "A/B 方案對比", ja: "複数案比較" },
    ],
  },
  {
    id: "finishes-furniture",
    category: "style",
    icon: "palette",
    title: {
      en: "Wall/Floor Swatches & Interactive 3D Furniture Layout",
      "zh-Hans": "墙地换色与 3D 软装自由摆位",
      "zh-Hant": "牆地換色與 3D 軟裝自由擺位",
      ja: "壁・床材カラー変更＆3D家具レイアウト",
    },
    where: {
      en: "Left Rail → Style → Wall & Floor / Furniture",
      "zh-Hans": "左轨 → 风格换装 → 墙地换色 / 家具清单",
      "zh-Hant": "左軌 → 風格換裝 → 牆地換色 / 傢俬清單",
      ja: "左レール → スタイル → 壁・床色 / 家具一覧",
    },
    desc: {
      en: "Fine-tune paint colors and wood tones, drag furniture directly in 3D or 2D plan view, swap look-alike items at lower cost and undo any step safely.",
      "zh-Hans": "微调乳胶漆与木地板色号，在 3D / 2D 画面中直接拖拽摆放家具，支持相似平替替换、成套搭配与多步撤销。",
      "zh-Hant": "微調乳膠漆與木地板色號，在 3D / 2D 畫面中直接拖拽擺放傢俬，支援相似平替替換、成套搭配與多步撤銷。",
      ja: "塗装色や床トーンを微調整し、3D/2D画面で家具を直接ドラッグ配置。類似アイテムへの差替えやUndoにも対応。",
    },
    tags: [
      { en: "3D Drag & Drop", "zh-Hans": "3D 直接拖拽", "zh-Hant": "3D 直接拖拽", ja: "3Dドラッグ配置" },
      { en: "Look-Alike Swap", "zh-Hans": "相似平替款", "zh-Hant": "相似平替款", ja: "類似アイテム提案" },
      { en: "Instant Undo", "zh-Hans": "随时撤销", "zh-Hant": "隨時撤銷", ja: "ワンクリックUndo" },
    ],
  },
  {
    id: "direct-ux-assets",
    category: "style",
    icon: "spark",
    title: {
      en: "3D PBR Materials, Click-to-Edit Bar, 40-Step Undo/Redo & Custom Texture/GLB Upload",
      "zh-Hans": "3D PBR 质感画布、点谁改谁悬浮栏、40 步全局撤销重做与自传贴图/GLB",
      "zh-Hant": "3D PBR 質感畫布、點誰改誰懸浮欄、40 步全局撤銷重做與自傳貼圖/GLB",
      ja: "3D PBR質感・直接編集バー・40段階Undo/Redo＆カスタムテクスチャ/GLB",
    },
    where: {
      en: "3D Viewport Click / Bottom Canvas Bar → Undo · Redo · Assets",
      "zh-Hans": "3D 画布直接点击 / 画布底部工具栏 → 撤销 · 重做 · 上传素材",
      "zh-Hant": "3D 畫布直接點擊 / 畫布底部工具列 → 撤銷 · 重做 · 上傳素材",
      ja: "3Dビュー直接クリック / 下部ツールバー → 元に戻す・やり直し・素材追加",
    },
    desc: {
      en: "Click any furniture, cabinet, floor or wall right inside the PBR 3D viewport to rotate, duplicate, swap or resize via the floating context bar; crop real showroom tile/wood photos or upload custom .glb 3D models, backed by a 40-step global Undo/Redo stack.",
      "zh-Hans": "在升级版 PBR 光影与天空穹顶 3D 视口中「点谁改谁」，点击家具、定制柜、地面或墙面即弹出悬浮操作栏（旋转/复制/替换/改宽）；支持实拍展厅地砖木纹裁切无缝贴图与自定义 .glb 模型上传，并配有全模块 40 步撤销与重做。",
      "zh-Hant": "在升級版 PBR 光影與天空穹頂 3D 視口中「點誰改誰」，點擊傢俬、訂造櫃、地面或牆面即彈出懸浮操作欄；支援實拍展廳地磚木紋裁切無縫貼圖與自訂 .glb 模型上傳，並配有全模組 40 步撤銷與重做。",
      ja: "PBR質感とスカイドーム対応3Dビュー上で家具・収納・床・壁をクリックするだけで回転・複製・差替えが可能。ショールーム写真のシームレス貼付や独自.glbモデル追加、全モジュール横断の40段階Undo/Redoに対応。",
    },
    tags: [
      { en: "Click-to-Edit 3D", "zh-Hans": "点谁改谁悬浮栏", "zh-Hant": "點誰改誰懸浮欄", ja: "3D直接編集バー" },
      { en: "40-Step Undo/Redo", "zh-Hans": "40 步全局撤销重做", "zh-Hant": "40 步全局撤銷重做", ja: "40段階Undo/Redo" },
      { en: "Custom Texture & GLB", "zh-Hans": "自传贴图 & GLB", "zh-Hant": "自傳貼圖 & GLB", ja: "テクスチャ/GLB追加" },
    ],
  },
  {
    id: "kids-room-air",
    category: "style",
    icon: "shield",
    title: {
      en: "Growable Kids' Room (Ages 0–18) & HCHO / TVOC Air Quality Tracker",
      "zh-Hans": "成长型儿童房（0–18 岁三阶段）与完工甲醛/TVOC 空气追踪",
      "zh-Hant": "成長型兒童房（0–18 歲三階段）與完工甲醛/TVOC 空氣追蹤",
      ja: "成長型子ども部屋（0〜18歳3段階）＆ホルムアルデヒド空気追跡",
    },
    where: {
      en: "Left Rail → Kids Room",
      "zh-Hans": "左轨 → 儿童房",
      "zh-Hant": "左軌 → 兒童房",
      ja: "左レール → 子ども部屋",
    },
    desc: {
      en: "Preview zero-demolition 3D room evolution across ages 0–6, 6–12 and 12–18, run a 6-point child-safety 3D fly-to audit, and track post-renovation HCHO/TVOC ventilation decay curves against national (0.08) and kid-safe (0.05 mg/m³) thresholds.",
      "zh-Hans": "覆盖 0–6 / 6–12 / 12–18 岁零砸墙三阶段 3D 演进预览与全风格低饱和配色，内置 6 项全屋适娃安全 3D 飞镜体检，并联动多日通风甲醛 (HCHO) / TVOC 衰减热力图与国标 (0.08) / 有娃 (0.05 mg/m³) 双达标线。",
      "zh-Hant": "覆蓋 0–6 / 6–12 / 12–18 歲零砸牆三階段 3D 演進預覽與全風格低飽和配色，內置 6 項全屋適娃安全 3D 飛鏡體檢，並聯動多日通風甲醛 (HCHO) / TVOC 衰減熱力圖與雙達標線。",
      ja: "0〜6歳・6〜12歳・12〜18歳の解体不要3段階3D変化をプレビュー。6項目の子ども安全3Dフライト診断と、完工後のホルムアルデヒド/TVOC換気減衰カーブ・基準値チェックに対応します。",
    },
    tags: [
      { en: "3-Stage Evolution", "zh-Hans": "0–18 岁三阶段演进", "zh-Hant": "0–18 歲三階段演進", ja: "3段階成長レイアウト" },
      { en: "6-Point Child Audit", "zh-Hans": "6 项适娃安全飞镜", "zh-Hant": "6 項適娃安全飛鏡", ja: "6項目安全診断" },
      { en: "HCHO / TVOC Heatmap", "zh-Hans": "甲醛热力图与衰减", "zh-Hant": "甲醛熱力圖與衰減", ja: "HCHO/TVOC監視" },
    ],
  },
  {
    id: "pet-friendly-home",
    category: "style",
    icon: "home",
    title: {
      en: "3D Pet-Friendly Home Engine (Powered / Unpowered Modes × MEP Sync)",
      "zh-Hans": "3D 宠物友好型家装（插电/非插电双模式 × 水电联动）",
      "zh-Hant": "3D 寵物友好型家裝（插電/非插電雙模式 × 水電聯動）",
      ja: "3Dペット共生ホーム（電動/非電動デュアルモード＆設備連動）",
    },
    where: {
      en: "Left Rail → Pet Home",
      "zh-Hans": "左轨 → 宠物友好",
      "zh-Hant": "左軌 → 寵物友好",
      ja: "左レール → ペット共生",
    },
    desc: {
      en: "Design cat- and dog-friendly spaces in both powered mode (auto litter box, smart fountain & odor-control ERV with splash-proof MEP sockets auto-linked) and unpowered mode (cat climbing walls, pet flaps & scratch-resistant finishes), backed by a 6-point 3D fly-to audit.",
      "zh-Hans": "面向养猫/养狗家庭提供插电智能模式（自动猫砂盆、饮水机与除味新风，自动联动水电预留防溅插座）与非插电模式（猫爬墙、宠物门洞与耐抓材质）实时 3D 预览，并配备 6 项宠物与童宠共存 3D 飞镜体检。",
      "zh-Hant": "面向養貓/養狗家庭提供插電智能模式（自動貓砂盆、飲水機與除味新風，自動聯動水電預留防濺插座）與非插電模式（貓爬牆、寵物門洞與耐抓材質）即時 3D 預覽，並配備 6 項寵物與童寵共存 3D 飛鏡體檢。",
      ja: "電動モード（自動トイレ・給水器・消臭換気の防水コンセント自動連動）と非電動モード（キャットウォーク・ペットドア・耐傷仕上げ）の両方に対応し、6項目のペット・子ども共存3D診断を実行できます。",
    },
    tags: [
      { en: "Powered / Unpowered", "zh-Hans": "插电/非插电双模式", "zh-Hant": "插電/非插電雙模式", ja: "電動/非電動両対応" },
      { en: "MEP Socket Sync", "zh-Hans": "水电防溅插座联动", "zh-Hant": "水電防濺插座聯動", ja: "防水コンセント連動" },
      { en: "6-Point Pet Audit", "zh-Hans": "6 项童宠共存体检", "zh-Hant": "6 項童寵共存體檢", ja: "6項目ペット診断" },
    ],
  },

  // Finishes & Openings
  {
    id: "tiling-engine",
    category: "decor",
    icon: "layers",
    title: {
      en: "Whole-Home Seamless Tiling & Anti-Sliver Optimizer",
      "zh-Hans": "全屋通铺排砖与防窄条寻优算料",
      "zh-Hant": "全屋通鋪排磚與防窄條尋優算料",
      ja: "精密タイル割付＆端材再利用・細切れ防止",
    },
    where: {
      en: "Left Rail → Finishes → Tiling",
      "zh-Hans": "左轨 → 硬装门窗 → 铺砖",
      "zh-Hant": "左軌 → 硬裝門窗 → 鋪磚",
      ja: "左レール → 内装・窓 → タイル",
    },
    desc: {
      en: "Lay 600×1200 or 800×800 tiles across living rooms, shift origin automatically to eliminate ugly edge slivers, toggle threshold stones and reuse offcuts to lower wastage.",
      "zh-Hans": "支持 600×1200 / 800×800 / 木纹砖等全屋通铺或过门石拼接，自动寻优起铺点消除墙边小窄条，按余料复用精确算出购买片数与损耗。",
      "zh-Hant": "支援 600×1200 / 800×800 / 木紋磚等全屋通鋪或過門石拼接，自動尋優起鋪點消除牆邊小窄條，按餘料復用精確算出購買片數與損耗。",
      ja: "600×1200等の大判タイル割付を自動最適化して壁際の細い端切れを防止。端材再利用を加味した正確な発注枚数を積算。",
    },
    tags: [
      { en: "Anti-Sliver Optimizer", "zh-Hans": "防窄条寻优", "zh-Hant": "防窄條尋優", ja: "細切れ防止最適化" },
      { en: "Offcut Reuse BOM", "zh-Hans": "余料复用省砖", "zh-Hant": "餘料復用慳磚", ja: "端材再利用積算" },
      { en: "Seamless / Threshold", "zh-Hans": "通铺 / 过门石", "zh-Hant": "通鋪 / 過門石", ja: "通し貼り/見切り" },
    ],
  },
  {
    id: "ceiling-wall",
    category: "decor",
    icon: "layers",
    title: {
      en: "Cove Ceilings, Wainscoting & Feature Wall Elevations",
      "zh-Hans": "吊顶灯槽、墙裙护墙与背景墙立面",
      "zh-Hant": "假天花燈槽、牆裙護牆與背景牆立面",
      ja: "間接照明天井・腰壁・アクセントウォール",
    },
    where: {
      en: "Left Rail → Finishes → Ceiling & Wall",
      "zh-Hans": "左轨 → 硬装门窗 → 顶墙",
      "zh-Hant": "左軌 → 硬裝門窗 → 頂牆",
      ja: "左レール → 内装・窓 → 天井・壁",
    },
    desc: {
      en: "Configure double-eyelid or floating cove ceilings, slat/stone TV feature walls and wainscoting per room while keeping clear ceiling height synced to 3D and BOM.",
      "zh-Hans": "按房间配置双眼皮 / 悬浮灯槽吊顶、格栅岩板电视背景墙与护墙板，实时校验吊顶后净层高并联动造价。",
      "zh-Hant": "按房間配置雙眼皮 / 懸浮燈槽假天花、格柵岩板電視背景牆與護牆板，即時校驗吊頂後淨層高並聯動造價。",
      ja: "部屋ごとに間接照明付き天井やリブ壁・腰壁を設計。仕上げ後の有効天井高を3Dと見積に即時連動します。",
    },
    tags: [
      { en: "Cove & Eyelid Ceiling", "zh-Hans": "双眼皮/悬浮吊顶", "zh-Hant": "雙眼皮/懸浮天花", ja: "間接照明天井" },
      { en: "Feature Wall Elevation", "zh-Hans": "背景墙立面", "zh-Hant": "背景牆立面", ja: "アクセント壁展開" },
      { en: "Clear Height Sync", "zh-Hans": "净层高联动", "zh-Hant": "淨層高聯動", ja: "有効天井高連動" },
    ],
  },
  {
    id: "openings-levels",
    category: "decor",
    icon: "door",
    title: {
      en: "System Windows, Doors & Multi-Level Stairs",
      "zh-Hans": "系统门窗核价与复式多楼层楼梯",
      "zh-Hant": "系統門窗核價與複式多樓層樓梯",
      ja: "システム窓・建具見積＆多階層階段モデリング",
    },
    where: {
      en: "Left Rail → Finishes → Openings & Floors",
      "zh-Hans": "左轨 → 硬装门窗 → 门窗楼层",
      "zh-Hant": "左軌 → 硬裝門窗 → 門窗樓層",
      ja: "左レール → 内装・窓 → 窓・多層",
    },
    desc: {
      en: "Compare sliding, casement and Low-E acoustic windows with itemized glazing/hardware pricing, and model duplex floors, slabs and straight/L/U stairs.",
      "zh-Hans": "逐个配置断桥铝系统窗、三玻两腔隔音玻璃与极窄推拉门并自动核价，同时支持复式 / 叠拼多楼层与直跑/L/U 型楼梯建模。",
      "zh-Hant": "逐個配置斷橋鋁系統窗、三玻兩腔隔音玻璃與極窄推拉門並自動核價，同時支援複式多樓層與直跑/L/U 型樓梯建模。",
      ja: "断熱・防音サッシや引き戸の仕様別見積に対応。メゾネット・戸建向けの複数階層と直階段・L/U字階段も設計可能。",
    },
    tags: [
      { en: "Acoustic & Low-E Windows", "zh-Hans": "系统窗隔音核价", "zh-Hant": "系統窗隔音核價", ja: "断熱・防音窓見積" },
      { en: "Duplex Multi-Level", "zh-Hans": "复式多楼层", "zh-Hant": "複式多樓層", ja: "多階層対応" },
      { en: "Staircase Geometry", "zh-Hans": "楼梯踏步校验", "zh-Hant": "樓梯踏步校驗", ja: "階段寸法検証" },
    ],
  },
  {
    id: "laser-measure-wall-brush",
    category: "decor",
    icon: "plan",
    title: {
      en: "3D/2D Laser Measure, Free Wall Edit & Single-Surface Material Brush",
      "zh-Hans": "3D/2D 激光测距、自由改墙与单面材质刷（含鱼骨拼/人字拼）",
      "zh-Hant": "3D/2D 雷射測距、自由改牆與單面材質刷（含魚骨拼/人字拼）",
      ja: "3D/2Dレーザー計測・自由壁編集＆単面マテリアルブラシ（ヘリンボーン対応）",
    },
    where: {
      en: "Canvas Bottom Bar → 📏 Laser Measure · 🖌️ Material Brush · 📐 Edit Walls",
      "zh-Hans": "画布底部工具栏 → 📏 激光测距 · 🖌️ 材质刷 · 📐 自由改墙",
      "zh-Hant": "畫布底部工具列 → 📏 雷射測距 · 🖌️ 材質刷 · 📐 自由改牆",
      ja: "キャンバス下部バー → 📏 レーザー計測 · 🖌️ 材質ブラシ · 📐 壁編集",
    },
    desc: {
      en: "Measure point-to-point distances in 3D/2D with automatic 4-way clearance lines around selected furniture; drag, resize, merge or split non-load-bearing walls with live 3D & BOM recalc; and use Material Brush + Eyedropper to paint individual walls or lay chevron/herringbone floors with wastage math.",
      "zh-Hans": "在 3D/2D 中点对点激光测距，选中或拖拽家具时自动显示四向净距线；支持 2D 自由拖拽改墙、拆分/合并非承重墙并联动重算 3D 与全屋算量；单面材质刷与吸管取色可逐面刷涂网红色号或一键换法式鱼骨拼/人字拼地板并算清损耗。",
      "zh-Hant": "在 3D/2D 中點對點雷射測距，選中或拖拽傢俬時自動顯示四向淨距線；支援 2D 自由拖拽改牆、拆分/合併非承重牆並聯動重算 3D 與全屋算量；單面材質刷與吸管取色可逐面刷塗網紅色號或一鍵換法式魚骨拼/人字拼地板並算清損耗。",
      ja: "3D/2Dレーザー距離計測と家具選択時の4方向クリアランス自動表示、非耐力壁の自由ドラッグ・分割/統合（3D・積算即時連動）、さらに単面マテリアルブラシ＆スポイトによる個別壁塗装やヘリンボーン/シェブロン床のロス率算出に対応。",
    },
    tags: [
      { en: "Laser & 4-Way Clearance", "zh-Hans": "激光测距与四向净距", "zh-Hant": "雷射測距與四向淨距", ja: "レーザー・4方向計測" },
      { en: "Free Wall Edit Recalc", "zh-Hans": "自由改墙联动重算", "zh-Hant": "自由改牆聯動重算", ja: "自由壁編集・即時再計算" },
      { en: "Single-Wall Brush & Chevron", "zh-Hans": "单面材质刷/鱼骨拼", "zh-Hant": "單面材質刷/魚骨拼", ja: "単面ブラシ・ヘリンボーン" },
    ],
  },

  // Custom Cabinets
  {
    id: "cabinet-parametric",
    category: "cabinets",
    icon: "cabinet",
    title: {
      en: "Parametric Wardrobes, Kitchens & Entryway Cabinets",
      "zh-Hans": "参数化衣柜、橱柜与全屋定制分区",
      "zh-Hant": "參數化衣櫃、櫥櫃與全屋訂造分區",
      ja: "パラメトリック衣類収納・キッチン・玄関収納",
    },
    where: {
      en: "Left Rail → Cabinets",
      "zh-Hans": "左轨 → 定制柜",
      "zh-Hant": "左軌 → 訂造櫃",
      ja: "左レール → 造作収納",
    },
    desc: {
      en: "Design full-height wardrobes, L-corner kitchens, sideboards and shoe cabinets with beam/column notching, tall-door straighteners, hanging rails, drawers, fluted glass doors, LED strips and interactive 3D animated doors & drawers.",
      "zh-Hans": "自由配置一门到顶衣柜、L 型转角橱柜、餐边柜与玄关柜，支持包梁避柱切角、高门拉直器防变形提醒、长虹玻璃门、灯带与 3D 柜门/抽屉一键互动开合预览。",
      "zh-Hant": "自由配置一門到頂衣櫃、L 型轉角櫥櫃、餐邊櫃與玄關櫃，支援包樑避柱切角、高門拉直器防變形提醒、長虹玻璃門、燈帶與 3D 櫃門/抽屜一鍵互動開合預覽。",
      ja: "天井高ワードローブやL字コーナーキッチンを梁欠き・高扉反り止め補強付きで設計。引き出し・ガラス扉・LEDに加え、3Dで扉・引き出しの開閉アニメーションを確認できます。",
    },
    tags: [
      { en: "L-Corner & Beam Notch", "zh-Hans": "L 型转角与包梁避柱", "zh-Hant": "L 型轉角與包樑避柱", ja: "L字・梁欠き対応" },
      { en: "3D Animated Doors", "zh-Hans": "3D 互动开门/抽屉", "zh-Hant": "3D 互動開門/抽屜", ja: "3D扉開閉アニメ" },
      { en: "Tall-Door Straightener", "zh-Hans": "高门拉直器", "zh-Hant": "高門拉直器", ja: "反り止め補強" },
    ],
  },
  {
    id: "cabinet-pricing-cnc",
    category: "cabinets",
    icon: "shield",
    title: {
      en: "Projection vs. Unfolded Pricing Audit & CNC Cutlists",
      "zh-Hans": "投影 vs 展开双核价对比与 1220×2440 开料图",
      "zh-Hant": "投影 vs 展開雙核價對比與 1220×2440 開料圖",
      ja: "投影 vs 展開エリア二重見積＆1220×2440 板取り図",
    },
    where: {
      en: "Left Rail → Cabinets → Pricing & Cutlist",
      "zh-Hans": "左轨 → 定制柜 → 核价对比与开料排版",
      "zh-Hant": "左軌 → 訂造櫃 → 核價對比與開料排版",
      ja: "左レール → 造作収納 → 見積比較・板取り",
    },
    desc: {
      en: "Compare projection-area quotes against true unfolded board area side by side, expose hidden drawer/hinge surcharges and auto-nest 1220×2440mm factory CNC sheets.",
      "zh-Hans": "同屏对比商家「投影面积」与真实「展开面积」报价，拆清见光板、抽屉和五金加价，并自动排布 1220×2440mm 工厂板材开料图。",
      "zh-Hant": "同屏對比商家「投影面積」與真實「展開面積」報價，拆清見光板、抽屜和五金加價，並自動排布 1220×2440mm 工廠板材開料圖。",
      ja: "投影面積と実展開面積の見積を並べて比較し、引き出し・金物の追加費用を可視化。工場用1220×2440板取り図も自動生成。",
    },
    tags: [
      { en: "Projection vs Unfolded", "zh-Hans": "投影 vs 展开核价", "zh-Hant": "投影 vs 展開核價", ja: "投影vs展開比較" },
      { en: "1220×2440 CNC Nest", "zh-Hans": "1220×2440 开料图", "zh-Hant": "1220×2440 開料圖", ja: "1220×2440板取り" },
      { en: "Hardware Transparency", "zh-Hans": "五金防增项", "zh-Hant": "五金防增項", ja: "金物追加費可視化" },
    ],
  },

  // Lighting & 720° Tour
  {
    id: "lighting-sun",
    category: "lighting",
    icon: "sun",
    title: {
      en: "Four-Season Sun Study, West Glare & Room Lux Check",
      "zh-Hans": "四季分时日照、西晒热负荷与逐房照度体检",
      "zh-Hant": "四季分時日照、西曬熱負荷與逐房照度體檢",
      ja: "四季の日照・西日シミュレーション＆各室照度診断",
    },
    where: {
      en: "Left Rail → Lighting",
      "zh-Hans": "左轨 → 光影日照",
      "zh-Hant": "左軌 → 光影日照",
      ja: "左レール → 照明・日照",
    },
    desc: {
      en: "Scrub through Spring/Summer/Autumn/Winter sun angles based on your compass north, detect west-facing glare & heat risk, and verify every room hits healthy Lux & 2700K–5000K color temperature.",
      "zh-Hans": "结合户型正北朝向模拟春夏秋冬不同时刻阳光进深，提前预警客厅/主卧西晒炫光，并按无主灯/主灯布灯方案逐房核算照度 (Lux) 与色温。",
      "zh-Hant": "結合戶型正北朝向模擬春夏秋冬不同時刻陽光進深，提前預警客廳/主人房西曬眩光，並按布燈方案逐房核算照度 (Lux) 與色溫。",
      ja: "方位に基づき春夏秋冬の太陽光入射を再現し西日グレアを警告。ダウンライトや間接照明の配置ごとに各室の照度(Lux)を検証。",
    },
    tags: [
      { en: "4-Season Sun Path", "zh-Hans": "四季分时日照", "zh-Hant": "四季分時日照", ja: "四季日照解析" },
      { en: "West Glare Alert", "zh-Hans": "西晒炫光预警", "zh-Hant": "西曬眩光預警", ja: "西日グレア警告" },
      { en: "Per-Room Lux Audit", "zh-Hans": "逐房照度体检", "zh-Hant": "逐房照度體檢", ja: "各室Lux診断" },
    ],
  },
  {
    id: "panorama-render",
    category: "lighting",
    icon: "tour",
    title: {
      en: "720° Multi-Room Tour, Cloud GPU 1:1 AI Photoreal Render & Walkthrough / MEP Video",
      "zh-Hans": "720° 漫游、云端 GPU 电影级 1:1 AI 实景渲染、毛坯翻新与水电生长视频",
      "zh-Hant": "720° 漫遊、雲端 GPU 電影級 1:1 AI 實景渲染、毛坯翻新與水電生長影片",
      ja: "720°ツアー、クラウドGPU 1:1 AI映画品質レンダリング、現況改装＆設備成長動画",
    },
    where: {
      en: "Topbar Viewport → 720° Tour / Render Studio",
      "zh-Hans": "顶栏视口 → 720° 漫游 / 效果图工作室",
      "zh-Hant": "頂欄視口 → 720° 漫遊 / 效果圖工作室",
      ja: "上部ビュー切替 → 720°ツアー / パーススタジオ",
    },
    desc: {
      en: "Walk rooms via 720° doorway hotspots; capture live 3D views for cloud GPU 1:1 photoreal renders with before/after wipe slider, persistent cloud cache and brush-mask local redraw; restage bare raw-room photos with matched cost ranges; and export walkthrough or 5-stage MEP growth videos right in the browser.",
      "zh-Hans": "一键进入 720° 全景热点穿梭看房；在效果图工作室截取真实 3D 室内视角，由云端 GPU 生成电影级 1:1 写实效果图（支持前后滑杆对比、云端缓存与笔刷局部重绘）、上传毛坯实拍图一键翻新并联动造价，更可直接在浏览器录制导出平滑漫游与 5 阶段水电生长视频 (.webm)。",
      "zh-Hant": "一鍵進入 720° 全景熱點穿梭睇樓；在效果圖工作室截取真實 3D 室內視角，由雲端 GPU 生成電影級 1:1 寫實效果圖（支援前後滑桿對比、雲端快取與筆刷局部重繪）、上傳毛坯實拍圖一鍵翻新並聯動造價，更可直接在瀏覽器錄製匯出平滑漫遊與 5 階段水電生長影片 (.webm)。",
      ja: "720°ドアホットスポット散策に加え、パーススタジオでは実3D視点からクラウドGPU 1:1フォトリアル描画（比較スライダー・クラウドキャッシュ・ブラシ部分再描画対応）、スケルトン写真の一括改装、ブラウザ直結のウォークスルー＆5段階設備成長動画(.webm)出力に対応。",
    },
    tags: [
      { en: "Cloud GPU 1:1 Render", "zh-Hans": "云端 GPU 1:1 实景渲染", "zh-Hant": "雲端 GPU 1:1 實景渲染", ja: "クラウドGPU 1:1描画" },
      { en: "Raw Room Staging", "zh-Hans": "毛坯照一键翻新", "zh-Hant": "毛坯照一鍵翻新", ja: "スケルトン一括改装" },
      { en: "Walkthrough & MEP Video", "zh-Hans": "漫游与水电视频", "zh-Hant": "漫遊與水電影片", ja: "漫遊・設備動画" },
    ],
  },

  // Budget, Audit & Delivery
  {
    id: "unified-budget",
    category: "budget",
    icon: "wallet",
    title: {
      en: "Unified Whole-Home Budget Ledger & Landed Breakdown",
      "zh-Hans": "整屋统一预算总账与跨境到岸明细",
      "zh-Hant": "整屋統一預算總賬與跨境到岸明細",
      ja: "家全体の統一予算台帳＆越境到着コスト内訳",
    },
    where: {
      en: "Top Budget Pill / Left Rail → Budget → Plan",
      "zh-Hans": "顶栏预算胶囊 / 左轨 → 预算避坑 → 方案",
      "zh-Hant": "頂欄預算膠囊 / 左軌 → 預算避坑 → 方案",
      ja: "上部予算ピル / 左レール → 予算・監査 → プラン",
    },
    desc: {
      en: "One single source of truth combining base hard-decor, tiling, custom cabinets and loose furniture — plus cross-border sea freight CBM, duty, GST and lead times.",
      "zh-Hans": "把基装顶墙、铺砖主材、全屋定制柜与活动家具 4 大块合成一本实时总账，同步算清大湾区直采海运 CBM 体积、关税/GST 与交期。",
      "zh-Hant": "把基裝頂牆、鋪磚主材、全屋訂造櫃與活動傢俬 4 大塊合成一本即時總賬，同步算清大灣區直採海運 CBM 體積、關稅/GST 與交期。",
      ja: "内装下地・タイル・造作収納・置き家具の4区分を一元管理。海上輸送CBM・関税/消費税・納期の到着総額も自動計算。",
    },
    tags: [
      { en: "4-Bucket Single Ledger", "zh-Hans": "4 大块统一总账", "zh-Hant": "4 大塊統一總賬", ja: "4区分一元台帳" },
      { en: "Sea Freight & GST", "zh-Hans": "海运 CBM 与税费", "zh-Hant": "海運 CBM 與稅費", ja: "海運CBM・関税" },
      { en: "Multi-Currency", "zh-Hans": "多币种换算", "zh-Hant": "多幣種換算", ja: "多通貨換算" },
    ],
  },
  {
    id: "quote-audit",
    category: "budget",
    icon: "shield",
    title: {
      en: "Renovation Quote, Contract & Forwarder CBM Risk Audit",
      "zh-Hans": "装修报价合同避坑与货代 CBM 账单核查",
      "zh-Hant": "裝修報價合約避坑與貨代 CBM 賬單核查",
      ja: "施工見積・契約書リスク監査＆フォワーダーCBM検算",
    },
    where: {
      en: "Left Rail → Budget → Audit / Order",
      "zh-Hans": "左轨 → 预算避坑 → 避坑 / 落单",
      "zh-Hant": "左軌 → 預算避坑 → 避坑 / 落單",
      ja: "左レール → 予算・監査 → 監査 / 発注",
    },
    desc: {
      en: "Paste any contractor renovation quote or shipping invoice to automatically catch missing items, inflated MEP unit rates, fake CBM volume padding and cross-check real Zhihu owner reviews.",
      "zh-Hans": "粘贴装修公司报价或海运货代账单，对照你家真实户型算量自动揪出漏项拆项、水电高价陷阱与 CBM 虚报，附知乎真实业主口碑参考。",
      "zh-Hant": "貼上裝修公司報價或海運貨代賬單，對照你家真實戶型算量自動揪出漏項拆項、水電高價陷阱與 CBM 虛報，附知乎真實業主口碑參考。",
      ja: "施工見積や輸送請求書を貼り付けるだけで、図面数量との乖離・抜け漏れ・CBM水増しを自動検出し交渉ポイントを提示。",
    },
    tags: [
      { en: "Hidden Add-on Check", "zh-Hans": "拆项增项预警", "zh-Hant": "拆項增項預警", ja: "隠れ追加費検知" },
      { en: "CBM Volume Audit", "zh-Hans": "货代 CBM 核查", "zh-Hant": "貨代 CBM 核查", ja: "CBM水増し検算" },
      { en: "Real Owner Insights", "zh-Hans": "真实口碑佐证", "zh-Hant": "真實口碑佐證", ja: "実体験レビュー参照" },
    ],
  },
  {
    id: "six-sheets-share",
    category: "budget",
    icon: "download",
    title: {
      en: "6-Sheet Construction Drawings & Privacy-Safe Family Share",
      "zh-Hans": "6 联施工图交付包与隐私只读分享页",
      "zh-Hant": "6 聯施工圖交付包與私隱唯讀分享頁",
      ja: "6面施工図パッケージ出力＆閲覧専用共有リンク",
    },
    where: {
      en: "Topbar Right → Deliver & Export",
      "zh-Hans": "顶栏右侧 → 交付与导出",
      "zh-Hant": "頂欄右側 → 交付與匯出",
      ja: "上部バー右 → 納品・出力",
    },
    desc: {
      en: "Generate a contractor-ready 6-sheet PDF & DXF drawing set (floorplan, demolition, tiling, ceiling, MEP, cabinet elevations) and create a read-only /s/[token] share link for family voting.",
      "zh-Hans": "一键导出可直接给工长落地施工的 6 联施工图 (PDF/DXF：原始/拆改/铺砖/吊顶/水电/柜体立面)，并生成隐藏隐私的 /s/[token] 链接给家人点赞留言。",
      "zh-Hant": "一鍵匯出可直接給師傅落地施工的 6 聯施工圖 (PDF/DXF：原始/拆改/鋪磚/假天花/水電/櫃體立面)，並生成隱藏私隱的 /s/[token] 連結給家人點讚留言。",
      ja: "平面・解体・タイル・天井・設備・収納立面の6面施工図(PDF/DXF)を一括出力。家族投票用の閲覧専用/s/[token]リンクも発行。",
    },
    tags: [
      { en: "6-Sheet CAD Pack", "zh-Hans": "6 联施工图", "zh-Hant": "6 聯施工圖", ja: "6面施工図" },
      { en: "DXF / PDF", "zh-Hans": "DXF/PDF", "zh-Hant": "DXF/PDF", ja: "DXF/PDF" },
      { en: "Privacy /s/[token]", "zh-Hans": "隐私保护分享", "zh-Hant": "私隱保護分享", ja: "プライバシー共有" },
    ],
  },
  {
    id: "factory-group-buy",
    category: "budget",
    icon: "home",
    title: {
      en: "GBA Factory Direct RFQs & Estate Container Pooling",
      "zh-Hans": "大湾区工厂直采询价与同楼盘拼柜团购",
      "zh-Hant": "大灣區工廠直採詢價與同屋苑拼櫃團購",
      ja: "大湾区工場への直接見積＆同物件コンテナ混載",
    },
    where: {
      en: "Left Rail → Budget → Order / Navbar → Estate Pooling",
      "zh-Hans": "左轨 → 预算避坑 → 落单 / 顶栏 → 同楼盘拼单",
      "zh-Hant": "左軌 → 預算避坑 → 落單 / 頂欄 → 同屋苑拼單",
      ja: "左レール → 予算 → 発注 / 上部 → 物件共同購入",
    },
    desc: {
      en: "Dispatch structured bilingual RFQs directly to vetted Shunde/Foshan factories with online mobile factory quotes, and join neighbors in your estate to split sea-container freight.",
      "zh-Hans": "把家具与定制柜清单生成标准中文工厂询价单，支持工厂手机端在线回价；同楼盘邻居拼单拼柜，大幅摊薄海运费并解锁阶梯团购价。",
      "zh-Hant": "把傢俬與訂造櫃清單生成標準中文工廠詢價單，支援工廠手機端在線回價；同屋苑鄰居拼單拼櫃，大幅攤薄海運費並解鎖階梯團購價。",
      ja: "家具・収納リストを中国語/英語併記で工場へ直接見積依頼。同じマンションの隣人と混載輸送して運賃と単価を圧縮できます。",
    },
    tags: [
      { en: "Bilingual Factory RFQ", "zh-Hans": "工厂直采询价", "zh-Hant": "工廠直採詢價", ja: "工場直接RFQ" },
      { en: "Estate Container Pool", "zh-Hans": "同楼盘拼柜", "zh-Hant": "同屋苑拼櫃", ja: "同物件混載割" },
      { en: "Order Timeline", "zh-Hans": "备货交期追踪", "zh-Hant": "備貨交期追蹤", ja: "納期スケジュール" },
    ],
  },
  {
    id: "construction-command",
    category: "budget",
    icon: "layers",
    title: {
      en: "Construction Command Center (10-Stage Gantt × 7-Phase Photo QC × 12-Category Ledger)",
      "zh-Hans": "施工控费指挥台（10 阶段甘特图 × 7 阶段拍照验收 × 12 大项记账）",
      "zh-Hant": "施工控費指揮台（10 階段甘特圖 × 7 階段拍照驗收 × 12 大項記賬）",
      ja: "施工・会計コマンドセンター（10工程ガント × 7段階写真検査 × 12項目会計）",
    },
    where: {
      en: "Left Rail → Site & Cost",
      "zh-Hans": "左轨 → 施工控费",
      "zh-Hant": "左軌 → 施工控費",
      ja: "左レール → 施工・会計",
    },
    desc: {
      en: "Manage the entire build in one hub: a 3D-linked 10-stage renovation Gantt schedule, 7-phase on-site inspection checklists with mobile photo archiving, a 12-category real-expense ledger (auto-flagging >10% change-order overruns), multi-vendor bid comparison and 14 quick renovation calculators.",
      "zh-Hans": "把工地进度、现场验收与装修账本合成一座指挥台：与 3D 视口联动的 10 阶段工期甘特图、7 阶段工地验收清单与手机现场拍照归档、12 大项全屋实付记账（增项超 10% 自动预警）、多供应商比价及 14 项装修算量速算工具。",
      "zh-Hant": "把工地進度、現場驗收與裝修賬本合成一座指揮台：與 3D 視口聯動的 10 階段工期甘特圖、7 階段工地驗收清單與手機現場拍照歸檔、12 大項全屋實付記賬（增項超 10% 自動預警）、多供應商比價及 14 項裝修算量速算工具。",
      ja: "3D連動10工程ガントチャート、モバイル写真アーカイブ付き7段階現場検査チェックリスト、12大区分実費台帳（10%超の追加工事を自動警告）、複数業者見積比較、14種のリフォーム計算ツールを一元管理できます。",
    },
    tags: [
      { en: "10-Stage 3D Gantt", "zh-Hans": "10 阶段 3D 甘特图", "zh-Hant": "10 階段 3D 甘特圖", ja: "10工程3Dガント" },
      { en: "7-Phase Photo QC", "zh-Hans": "7 阶段拍照验收", "zh-Hant": "7 階段拍照驗收", ja: "7段階写真検査" },
      { en: "12-Category Ledger", "zh-Hans": "12 大项记账防超支", "zh-Hant": "12 大項記賬防超支", ja: "12区分実費台帳" },
    ],
  },
  {
    id: "ai-copilot",
    category: "budget",
    icon: "chat",
    title: {
      en: "Master Kanshan AI Copilot (Natural-Language Editing × 25+ Live 3D Tools)",
      "zh-Hans": "看山师傅 AI 副驾（自然语言改全屋 × 25+ 项 3D 实时工具）",
      "zh-Hant": "看山師傅 AI 副駕（自然語言改全屋 × 25+ 項 3D 即時工具）",
      ja: "看山AIコパイロット（自然言語で全室編集 × 25以上の3D即時ツール）",
    },
    where: {
      en: "Canvas Bottom-Left → Master Kanshan AI Copilot",
      "zh-Hans": "画布左下角 → 看山师傅 AI 副驾",
      "zh-Hant": "畫布左下角 → 看山師傅 AI 副駕",
      ja: "キャンバス左下 → 看山AIコパイロット",
    },
    desc: {
      en: "Chat directly from the bottom-left dock with room-scoped precision: swap styles, build a growable kids' room, add powered/unpowered pet-friendly gear, paint a single wall in trending shades or lay French chevron floors, and verify MEP & Foshan landed costs in real time. Sign in with Zhihu to auto-save in the cloud and pick up seamlessly across phone and desktop.",
      "zh-Hans": "在画布左下角直接对话，支持勾选指定房间局部修改：换风格、配成长型儿童房、配置宠物友好插电/非插电设备、单面墙刷涂网红色号或换法式鱼骨拼、同步核对水电与佛山直采落地价；知乎账号登录后方案自动云端保存，手机与电脑随时无缝接续。",
      "zh-Hant": "在畫布左下角直接對話，支援勾選指定房間局部修改：換風格、配成長型兒童房、配置寵物友好插電/非插電設備、單面牆刷塗網紅色號或換法式魚骨拼、同步核對水電與佛山直採落地價；知乎帳號登入後方案自動雲端保存，手機與電腦隨時無縫接續。",
      ja: "キャンバス左下から自然言語で部屋単位の編集を依頼可能。スタイル変更、成長型子ども部屋、ペット対応の電動/非電動設備、単面ペイント・フランス式ヘリンボーン床、設備と仏山直採価格の即時確認まで対応。知乎アカウントでクラウド自動保存され、PC・スマホ間でシームレスに継続できます。",
    },
    tags: [
      { en: "25+ Live 3D Tools", "zh-Hans": "25+ 项 3D 实时工具", "zh-Hant": "25+ 項 3D 即時工具", ja: "25+ 3D即時ツール" },
      { en: "Room-Scoped Chat", "zh-Hans": "单房范围限定", "zh-Hant": "單房範圍限定", ja: "部屋単位の指示" },
      { en: "Cloud Sync", "zh-Hans": "云端自动保存", "zh-Hant": "雲端自動保存", ja: "クラウド自動同期" },
    ],
  },
];

export const HELP_PROMPTS: readonly HelpPromptItem[] = [
  {
    id: "prompt-furnish",
    category: "style",
    badge: { en: "Whole-Home Style", "zh-Hans": "整屋配家", "zh-Hant": "整屋配家", ja: "全室コーデ" },
    title: {
      en: "Cream Wood living room & master suite within budget",
      "zh-Hans": "原木奶油风客餐厅与主卧配齐，控制总预算",
      "zh-Hant": "原木奶油風客飯廳與主人房配齊，控制總預算",
      ja: "予算内でクリームウッド風のLDKと主寝室をコーディネート",
    },
    prompt: {
      en: "Design my living room, dining area and master bedroom in a warm Cream & Oak style, keep total landed budget under SGD 18,000, and make sure every item fits my elevator.",
      "zh-Hans": "帮我按原木奶油风配齐客厅、餐厅和主卧，活动家具到岸总预算控制在 18,000 新币以内，并检查所有大件能否顺利进电梯和入户门。",
      "zh-Hant": "幫我按原木奶油風配齊客廳、飯廳和主人房，活動傢俬到岸總預算控制在 18,000 新幣以內，並檢查所有大件能否順利進電梯和入戶門。",
      ja: "リビング・ダイニング・主寝室を温かみのあるクリーム＆オーク調でコーディネートしてください。到着総額を予算内に収め、エレベーター搬入可否も確認してください。",
    },
  },
  {
    id: "prompt-tiling",
    category: "decor",
    badge: { en: "Tiling & BOM", "zh-Hans": "排砖算料", "zh-Hant": "排磚算料", ja: "タイル積算" },
    title: {
      en: "Seamless 600×1200 living-dining tiling + anti-sliver BOM",
      "zh-Hans": "客餐厅 600×1200 柔光砖通铺 + 防窄条寻优算料",
      "zh-Hant": "客飯廳 600×1200 柔光磚通鋪 + 防窄條尋優算料",
      ja: "600×1200大判タイルの通し貼り＋端切れ防止積算",
    },
    prompt: {
      en: "Lay 600×1200mm matte warm-grey tiles seamlessly across the living and dining rooms with no threshold stone, run anti-sliver optimization, and give me the exact box count with offcut reuse.",
      "zh-Hans": "给客餐厅做 600×1200mm 浅暖灰柔光砖通铺（不要过门石），开启防窄条起铺点寻优和余料复用，帮我算出精确采购片数、损耗率和主材预算。",
      "zh-Hant": "給客飯廳做 600×1200mm 淺暖灰柔光磚通鋪（不要過門石），開啟防窄條起鋪點尋優和餘料復用，幫我算出精確採購片數、損耗率和主材預算。",
      ja: "LDKに600×1200mmマットグレーのタイルを見切りなしで通し貼りし、細切れ防止と端材再利用を適用した正確な必要枚数とロス率を算出してください。",
    },
  },
  {
    id: "prompt-cabinet",
    category: "cabinets",
    badge: { en: "Custom Cabinets", "zh-Hans": "全屋定制", "zh-Hant": "全屋訂造", ja: "造作収納" },
    title: {
      en: "Master wardrobe & dining sideboard + projection vs unfolded pricing",
      "zh-Hans": "主卧一门到顶衣柜 + 餐边柜，对比投影与展开核价",
      "zh-Hant": "主人房一門到頂衣櫃 + 餐邊櫃，對比投影與展開核價",
      ja: "主寝室ワードローブ＆カップボード設計＋投影/展開見積比較",
    },
    prompt: {
      en: "Configure a full-height ENF wardrobe in the master bedroom (long/short hanging + 3 drawers) and a fluted-glass sideboard in the dining room; compare projection-area vs unfolded pricing.",
      "zh-Hans": "给主卧设计一组一门到顶 ENF 板材衣柜（含长短衣区和 3 个抽屉），餐厅配一组带长虹玻璃和灯带的餐边柜，并对比投影面积与展开面积两种报价哪种更划算。",
      "zh-Hant": "給主人房設計一組一門到頂 ENF 板材衣櫃（含長短衣區和 3 個抽屜），飯廳配一組帶長虹玻璃和燈帶的餐邊櫃，並對比投影面積與展開面積兩種報價哪種更划算。",
      ja: "主寝室に天井高ENFワードローブ（長短ハンガー＋引き出し3段）、ダイニングにガラス扉＋LED付きカップボードを配置し、投影見積と展開見積を比較してください。",
    },
  },
  {
    id: "prompt-reno-audit",
    category: "budget",
    badge: { en: "Quote Pitfall Audit", "zh-Hans": "报价避坑", "zh-Hant": "報價避坑", ja: "見積監査" },
    title: {
      en: "Audit contractor quote for MEP add-ons & missing items",
      "zh-Hans": "核查装修公司报价单的水电增项与漏项风险",
      "zh-Hant": "核查裝修公司報價單的水電增項與漏項風險",
      ja: "施工会社の見積書から電気・配管の追加費や漏れを検出",
    },
    prompt: {
      en: "Audit my renovation contractor quote against this floor plan: highlight any overpriced electrical/plumbing points, missing waterproofing or wall-prep items, and list exact questions to ask before signing.",
      "zh-Hans": "对照我现在的户型算量，帮我核查这份装修报价单：标出水电点位虚高、漏报防水/基层找平/美缝的坑，并给我一份签约前必问工长的避坑清单。",
      "zh-Hant": "對照我現在的戶型算量，幫我核查這份裝修報價單：標出水電點位虛高、漏報防水/基層找平/美縫的坑，並給我一份簽約前必問師傅的避坑清單。",
      ja: "この間取りの積算数量をもとに施工見積書を監査し、電気・配管単価の割高項目や防水・下地処理の抜け漏れ、契約前の確認事項をリスト化してください。",
    },
  },
  {
    id: "prompt-sun-wheelchair",
    category: "lighting",
    badge: { en: "Sun & Accessibility", "zh-Hans": "日照与净空", "zh-Hant": "日照與淨空", ja: "採光・バリアフリー" },
    title: {
      en: "Summer west-glare study & 90cm wheelchair clearance audit",
      "zh-Hans": "夏季西晒评估 + 全屋 90cm 轮椅通行净空体检",
      "zh-Hant": "夏季西曬評估 + 全屋 90cm 輪椅通行淨空體檢",
      ja: "夏至の西日診断＋全室90cm車椅子有効通路チェック",
    },
    prompt: {
      en: "Check summer 4pm west-sun glare in the living room and master bedroom, verify room Lux with 3000K lighting, and audit every corridor and doorway for 90cm wheelchair clearance.",
      "zh-Hans": "帮我检查夏季下午 4 点客厅和主卧的西晒炫光情况，给出 3000K 无主灯照度建议，并全面体检所有过道与房门是否满足 90cm 轮椅通行净空。",
      "zh-Hant": "幫我檢查夏季下午 4 點客廳和主人房的西曬眩光情況，給出 3000K 無主燈照度建議，並全面體檢所有過道與房門是否滿足 90cm 輪椅通行淨空。",
      ja: "夏季16時のリビング・主寝室の西日グレアと3000K照明時の各室照度(Lux)を確認し、全通路と建具で90cmの車椅子有効幅が確保されているか診断してください。",
    },
  },
  {
    id: "prompt-ceiling-windows",
    category: "decor",
    badge: { en: "Ceiling & Windows", "zh-Hans": "顶墙与门窗", "zh-Hant": "頂牆與門窗", ja: "天井・断熱窓" },
    title: {
      en: "Eyelid cove ceiling + acoustic Low-E windows for street noise",
      "zh-Hans": "客厅双眼皮灯槽吊顶 + 临街主卧升级隔音系统窗",
      "zh-Hant": "客廳雙眼皮燈槽假天花 + 臨街主人房升級隔音系統窗",
      ja: "リビング間接照明天井＋道路側主寝室の防音窓アップグレード",
    },
    prompt: {
      en: "Add a slim double-eyelid cove ceiling in the living room without sacrificing headroom, upgrade the street-facing bedroom to acoustic Low-E casement windows, and update the whole-home budget.",
      "zh-Hans": "客厅加一圈不压层高的双眼皮灯槽吊顶，临街主卧把窗户升级为断桥铝 Low-E 三玻隔音平开窗，帮我看一下净层高变化和新增造价。",
      "zh-Hant": "客廳加一圈不壓層高的雙眼皮燈槽假天花，臨街主人房把窗戶升級為斷橋鋁 Low-E 三玻隔音平開窗，幫我看一下淨層高變化和新增造價。",
      ja: "天井高を圧迫しないスリムな間接照明天井をリビングに追加し、道路側の主寝室をLow-E防音窓に変更した場合の有効高と追加費用を試算してください。",
    },
  },
  {
    id: "prompt-freight-cbm",
    category: "budget",
    badge: { en: "Freight CBM Audit", "zh-Hans": "货代核价", "zh-Hant": "貨代核價", ja: "海運CBM検算" },
    title: {
      en: "Verify forwarder sea-freight CBM & container pooling savings",
      "zh-Hans": "核对货代海运体积 CBM 是否虚报，算拼柜省多少",
      "zh-Hant": "核對貨代海運體積 CBM 是否虛報，算拼櫃省多少",
      ja: "フォワーダーの海上輸送CBM検算と混載割引シミュレーション",
    },
    prompt: {
      en: "Calculate the true packed CBM of my furniture and cabinets, flag any discrepancy against a forwarder quote of 14.5 CBM, and show how much I save by joining my estate container pool.",
      "zh-Hans": "按我现在的家具和定制柜清单算出真实打包总体积 (CBM)，对比货代报给我的 14.5 方是否存在虚报，并算一下参加同楼盘拼柜能省多少运费。",
      "zh-Hant": "按我現在的傢俬和訂造櫃清單算出真實打包總體積 (CBM)，對比貨代報給我的 14.5 方是否存在虛報，並算一下參加同屋苑拼櫃能省多少運費。",
      ja: "現在の家具・収納リストから実梱包CBMを算出し、提示された14.5 CBMの見積との差額と、同物件混載輸送で節約できる金額を教えてください。",
    },
  },
  {
    id: "prompt-budget-cut",
    category: "budget",
    badge: { en: "Budget Optimization", "zh-Hans": "预算压降", "zh-Hant": "預算壓降", ja: "コスト最適化" },
    title: {
      en: "Trim 20% off total budget without losing the look",
      "zh-Hans": "保持风格质感不变，把整屋预算稳稳压降 20%",
      "zh-Hant": "保持風格質感不變，把整屋預算穩穩壓降 20%",
      ja: "デザインの質感を保ったまま全体予算を20%削減",
    },
    prompt: {
      en: "Keep the same Cream Wood aesthetic and storage capacity, but trim 20% off my whole-home budget by swapping high-cost finishes or furniture for high-value equivalents and explain each trade-off.",
      "zh-Hans": "保持现在的原木奶油风视觉和收纳容量不变，帮我把整屋预算压降 20%：优先替换溢价高的软装或板材/瓷砖规格，并逐条说明取舍不影响居住体验的原因。",
      "zh-Hant": "保持現在的原木奶油風視覺和收納容量不變，幫我把整屋預算壓降 20%：優先替換溢價高的軟裝或板材/瓷磚規格，並逐條說明取捨不影響居住體驗的原因。",
      ja: "現在のデザインテイストと収納量を維持したまま全体予算を20%削減したいです。コスパの高い代替仕上げや家具への入替え案とトレードオフを提案してください。",
    },
  },
];

export const HELP_FAQS: readonly HelpFaqItem[] = [
  {
    id: "faq-budget",
    question: {
      en: "How is the whole-home budget calculated, and why do the top bar, Budget drawer and Style Sandbox always match?",
      "zh-Hans": "整屋参考总预算怎么算出来的？为什么顶栏总价、预算抽屉和风格沙盒永远一致？",
      "zh-Hant": "整屋參考總預算怎麼算出來的？為什麼頂欄總價、預算抽屜和風格沙盒永遠一致？",
      ja: "家全体の概算総額はどう計算されていますか？上部バーと各パネルの金額が常に一致するのはなぜですか？",
    },
    answer: {
      en: "Kanshan uses a single unified budget ledger covering 4 buckets — base hard-decor (ceilings/walls/MEP), tiling & floors, custom cabinets, and loose furniture (including cross-border freight CBM, duty and GST for your chosen market). Every preview or saved change recalculates the exact same engine in real time, so there are zero conflicting totals across panels.",
      "zh-Hans": "看山家装采用唯一统一总账引擎，实时汇总「基装与顶墙、铺砖主材、全屋定制柜、活动家具（含目标市场海运 CBM、关税与 GST 到岸费）」四大板块。无论你在排砖、定制柜还是风格沙盒里实时预览或保存改动，顶栏胶囊、右侧预算卡片与沙盒差价都读取同一套实时计算结果，彻底避免「各算各的账」。",
      "zh-Hant": "看山家裝採用唯一統一總賬引擎，即時匯總「基裝與頂牆、鋪磚主材、全屋訂造櫃、活動傢俬（含目標市場海運 CBM、關稅與 GST 到岸費）」四大板塊。無論你在排磚、訂造櫃還是風格沙盒裡即時預覽或保存改動，頂欄膠囊、右側預算卡片與沙盒差價都讀取同一套即時計算結果，徹底避免「各算各的賬」。",
      ja: "看山ホームでは「下地・天井壁」「タイル・床材」「造作収納」「置き家具（輸送CBM・関税・消費税含む）」の4区分を単一の統一エンジンでリアルタイム計算しています。どのパネルで変更しても上部バー・予算カード・テーマ切替の金額が常に完全に一致します。",
    },
  },
  {
    id: "faq-scale",
    question: {
      en: "What if my uploaded PDF or photo floor plan has inaccurate dimensions? How do I calibrate scale?",
      "zh-Hans": "上传 PDF 或手机拍的户型图尺寸不准怎么办？比例尺怎么标定？",
      "zh-Hant": "上傳 PDF 或手機拍的戶型圖尺寸不準怎麼辦？比例尺怎麼標定？",
      ja: "アップロードしたPDFや写真の縮尺がずれている場合、どうやって実寸校正しますか？",
    },
    answer: {
      en: "In Left Rail → Plan & MEP → Walls & Plan, click Upload/Replace Plan. After auto-detection, pick any wall with a known length from the developer brochure (for example, a 3.6m living room wall or standard 0.9m doorway) and enter its real dimension. All room areas, tile counts, cabinet widths and 90cm clearance checks automatically rescale to millimeter precision.",
      "zh-Hans": "进入「左轨 → 户型水电 → 户型墙体」点击上传/替换户型图，在识图后的比例尺标定一步，选中户型图上任意一段标注了真实长度的墙（例如客厅开间 3600mm 或标准 900mm 房门）并输入实测尺寸即可。整套户型的面积、铺砖片数、定制柜宽度与 90cm 净空都会同步精确缩放。",
      "zh-Hant": "進入「左軌 → 戶型水電 → 戶型牆體」點擊上傳/替換戶型圖，在識圖後的比例尺標定一步，選中戶型圖上任意一段標註了真實長度的牆（例如客廳開間 3600mm 或標準 900mm 房門）並輸入實測尺寸即可。整套戶型的面積、鋪磚片數、訂造櫃寬度與 90cm 淨空都會同步精確縮放。",
      ja: "「左レール → 間取・設備 → 間取・壁」から図面を読み込んだ際、パンフレット等で実寸がわかっている任意の壁（例：リビング幅3.6mやドア幅0.9m）を指定して実測値を入力してください。全室の面積・タイル枚数・収納幅・通路チェックがミリ単位で自動補正されます。",
    },
  },
  {
    id: "faq-traps",
    question: {
      en: "How does Kanshan help me avoid renovation add-on traps and cabinet pricing tricks?",
      "zh-Hans": "怎么用看山避开装修公司后期增项、水电高价和定制柜「投影 vs 展开」价格坑？",
      "zh-Hant": "怎麼用看山避開裝修公司後期增項、水電高價和訂造櫃「投影 vs 展開」價格坑？",
      ja: "施工の追加請求トラブルや造作収納の「投影 vs 展開」見積の罠はどう防げますか？",
    },
    answer: {
      en: "Two built-in checks protect you before paying a deposit: (1) In Custom Cabinets, Kanshan calculates both Projection Area and true Unfolded Board Area plus drawer/hinge hardware line-by-line so low-ball per-m² ads can't hide extra charges; (2) In Budget → Audit, paste any contractor or forwarder quote to compare it against your actual floor-plan quantities and expose missing prep work or inflated CBM.",
      "zh-Hans": "看山在签合同前为你设了两道防线：①「定制柜」面板同屏算出「投影面积」与真实「展开面积」以及抽屉、见光板、五金明细，一眼看穿低单价高增项套路；②「预算避坑 → 避坑」直接粘贴装修公司或海运货代报价单，系统对照你家真实户型算量自动揪出漏项、水电单价虚高和体积虚报。",
      "zh-Hant": "看山在簽合約前為你設了兩道防線：①「訂造櫃」面板同屏算出「投影面積」與真實「展開面積」以及抽屜、見光板、五金明細，一眼看穿低單價高增項套路；②「預算避坑 → 避坑」直接貼上裝修公司或海運貨代報價單，系統對照你家真實戶型算量自動揪出漏項、水電單價虛高和體積虛報。",
      ja: "契約前に2つのチェック機能で守ります。①「造作収納」では投影面積と実展開面積・金物追加費を並べて算出し、見せかけの低単価を見抜けます。②「予算・監査 → 監査」に施工会社や輸送業者の見積を貼るだけで、図面数量との乖離や抜け漏れを自動検出します。",
    },
  },
  {
    id: "faq-privacy",
    question: {
      en: "Is the /s/[token] share link safe to send to family or contractors? Will it expose private info?",
      "zh-Hans": "发给家人或工长的 /s/[token] 分享链接安全吗？会不会泄露隐私或被别人乱改方案？",
      "zh-Hant": "發給家人或師傅的 /s/[token] 分享連結安全嗎？會不會洩露私隱或被別人亂改方案？",
      ja: "家族や業者に送る /s/[token] 共有リンクは安全ですか？個人情報や編集権限は保護されますか？",
    },
    answer: {
      en: "Yes. Share links use an unguessable token and are strictly read-only for your design geometry and pricing. Recipients can browse the 3D/720° plan, vote thumbs-up/down and leave comments per furniture item, while sensitive account data, private factory reply tokens and edit permissions remain stripped and protected on the server.",
      "zh-Hans": "完全安全。`/s/[token]` 使用不可猜测的随机令牌且严格只读：家人或设计师只能浏览方案、对单品点赞/点踩和写批注，无法修改或删除你的原方案；同时服务端会自动剥离账号信息、工厂私密回价令牌与敏感字段，零隐私泄露风险。",
      "zh-Hant": "完全安全。`/s/[token]` 使用不可猜測的隨機令牌且嚴格唯讀：家人或設計師只能瀏覽方案、對單品點讚/點踩和寫批註，無法修改或刪除你的原方案；同時伺服端會自動剝離帳號資訊、工廠私密回價令牌與敏感欄位，零私隱洩露風險。",
      ja: "安全です。`/s/[token]` は推測不能なトークンによる完全な閲覧専用リンクです。受け取った相手は閲覧・いいね・コメントのみ可能で、設計データの改変はできません。またアカウント情報や工場用非公開トークンはサーバー側で完全に除外されます。",
    },
  },
  {
    id: "faq-render",
    question: {
      en: "What is the difference between 3D View, 720° Tour and Render? Do I need a gaming GPU?",
      "zh-Hans": "3D 实景、720° 漫游和写实效果图有什么区别？电脑没有独立显卡能流畅用吗？",
      "zh-Hant": "3D 實景、720° 漫遊和寫實效果圖有什麼區別？電腦沒有獨立顯卡能流暢用嗎？",
      ja: "3D空間・720°ツアー・パースの違いは何ですか？高性能なGPUが必要ですか？",
    },
    answer: {
      en: "No dedicated GPU or local renderer is needed. 3D View & 2D Plan run lightweight WebGL right in your browser for instant dragging and X-ray inspection; 720° Tour switches smoothly between doorway hotspots across rooms; and Render Studio delivers geometry-constrained AI 10-second photoreal renders (with local brush mask redraw), raw-room Virtual Staging, and browser-exported Walkthrough & 5-stage MEP Growth videos directly on the web.",
      "zh-Hans": "普通笔记本和手机浏览器都能流畅使用，无需独立显卡或任何本地渲染软件。「3D 实景 / 2D 平面」是浏览器实时轻量预览，方便秒级拖拽摆位与水电透视；「720° 漫游」支持在房间门口热点间沉浸式穿梭看全屋；「效果图」内置几何约束 AI 10 秒快渲（含局部涂抹重绘）、毛坯照一键翻新以及浏览器直出漫游与水电 5 阶段生长视频。",
      "zh-Hant": "普通手提電腦和手機瀏覽器都能流暢使用，無需獨立顯卡或任何本機渲染軟件。「3D 實景 / 2D 平面」是瀏覽器即時輕量預覽，方便秒級拖拽擺位與水電透視；「720° 漫遊」支援在房間門口熱點間沉浸式穿梭看全屋；「效果圖」內置幾何約束 AI 10 秒快渲（含局部塗抹重繪）、毛坯照一鍵翻新以及瀏覽器直出漫遊與水電 5 階段生長影片。",
      ja: "専用GPUや外部レンダラーは一切不要です。「3D空間・2D平面」はブラウザ上で軽快に編集でき、「720°ツアー」は部屋間をスムーズに散策可能。「パース」ではジオメトリ制約AI 10秒レンダリング（部分マスク再描画対応）、スケルトン写真一括改装、ウォークスルー＆設備5段階成長動画の書き出しまでWeb上で完結します。",
    },
  },
  {
    id: "faq-cloud-sync",
    question: {
      en: "Where are my floor plans and renovation designs saved? Can I continue editing across phone and computer?",
      "zh-Hans": "我的户型与装修方案保存在哪里？手机和电脑换设备还能继续改吗？",
      "zh-Hant": "我的戶型與裝修方案保存在哪裡？手機和電腦換裝置還能繼續改嗎？",
      ja: "作成した間取りやプランはどこに保存されますか？スマホとPCを切り替えて編集を続けられますか？",
    },
    answer: {
      en: "Sign in with your Zhihu account in one click and your floor plans, 3D layouts, finishes, site inspection photos and budgets are automatically saved securely in the cloud — seamlessly synced between desktop precision editing and 390px mobile on-site inspection. Guests can also freely tour official 3D Showrooms in read-only mode right in the browser with no software installation required.",
      "zh-Hans": "知乎账号一键登录后，你的户型图、3D 方案、单面材质、施工验收照片与预算明细都会自动加密保存在云端，桌面端精编与 390px 移动端工地现场验收无缝同步，换设备登录即可继续编辑；未登录状态也可免费只读漫游官方示范屋，全程打开浏览器即用，无需安装任何软件。",
      "zh-Hant": "知乎帳號一鍵登入後，你的戶型圖、3D 方案、單面材質、施工驗收照片與預算明細都會自動加密保存在雲端，桌面端精編與 390px 手機端工地現場驗收無縫同步，換裝置登入即可繼續編輯；未登入狀態也可免費唯讀漫遊官方示範屋，全程打開瀏覽器即用，無需安裝任何軟件。",
      ja: "知乎アカウントでワンクリックログインすると、間取り・3Dプラン・仕上げ・現場検査写真・予算明細がクラウドに暗号化して自動保存されます。PCでの精密編集と390pxモバイル現場検査がシームレスに同期され、端末を変えても続きから編集可能。未ログインでも公式3Dショールームをブラウザ上で無料体験でき、ソフトのインストールは不要です。",
    },
  },
];
