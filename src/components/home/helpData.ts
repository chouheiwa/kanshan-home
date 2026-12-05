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
      en: "Upload a PDF, photo or DXF floor plan with 1-click scale calibration, or launch a ready-made 3D Showroom template (HDB, Condo, HK, JP) in seconds.",
      "zh-Hans": "上传开发商 PDF / 照片 / DXF 户型图并一键标定比例尺，或直接从首页 3D 样板间（组屋 / 公寓 / 港日标准户型）秒开项目。",
      "zh-Hant": "上傳發展商 PDF / 照片 / DXF 戶型圖並一鍵標定比例尺，或直接從首頁 3D 示範單位秒開項目。",
      ja: "PDF・写真・DXF図面を取り込んで縮尺校正するか、ショールームの実例テンプレートから数秒で開始できます。",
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
      en: "Swap whole-home styles in the sandbox, tune seamless tiling, cove ceilings, acoustic windows and parametric wardrobes with instant 3D canvas preview.",
      "zh-Hans": "在风格沙盒一键切换奶油原木 / 现代极简 / 轻法，实时排砖、做吊顶背景墙、选系统门窗并配置一门到顶全屋定制柜。",
      "zh-Hant": "在風格沙盒一鍵切換奶油原木 / 現代極簡 / 輕法，即時排磚、做假天花背景牆、選系統門窗並配置全屋訂造櫃。",
      ja: "テーマ切替で全室スタイルを試し、タイル割付・間接照明天井・窓・オーダー収納を3D即時プレビューで調整。",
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
      en: "Track the unified 4-bucket whole-home ledger, turn on 3D MEP X-ray, check wheelchair clearance and audit contractor or forwarder quotes for hidden add-ons.",
      "zh-Hans": "顶部实时联动 4 大块整屋总账，开启 3D 水电透视、检查 90cm 轮椅净空，并粘贴装修报价单或货代海运账单自动抓出增项与虚报。",
      "zh-Hant": "頂部即時聯動 4 大塊整屋總賬，開啟 3D 水電透視、檢查 90cm 輪椅淨空，並貼上裝修報價單或貨代海運賬單自動抓出增項與虛報。",
      ja: "家全体の統一予算をリアルタイム確認。3D設備透視・動線チェック・施工見積や輸送見積の隠れコストを自動検知。",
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
      en: "Walk every room in 720° hotspot mode, send a read-only privacy link to family for votes, and export 6-sheet PDF/DXF drawings plus GBA factory RFQs.",
      "zh-Hans": "在 720° 热点漫游里逐房巡检，发只读分享链接让家人投票批注，一键导出 6 联施工图 (PDF/DXF) 和大湾区工厂中文询价单。",
      "zh-Hant": "在 720° 熱點漫遊裡逐房巡檢，發唯讀分享連結讓家人投票批註，一鍵匯出 6 聯施工圖 (PDF/DXF) 和大灣區工廠中文詢價單。",
      ja: "720°ツアーで各室を確認し、家族向け閲覧専用リンクを共有。6面施工図(PDF/DXF)と工場見積依頼書を一括出力。",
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
      en: "PDF / Photo / DXF Smart Floorplan & Scale Calibration",
      "zh-Hans": "PDF / 图片 / DXF 智能识房与比例尺标定",
      "zh-Hant": "PDF / 圖片 / DXF 智能識房與比例尺標定",
      ja: "PDF・画像・DXF 図面読取＆縮尺校正",
    },
    where: {
      en: "Left Rail → Plan & MEP → Walls & Plan",
      "zh-Hans": "左轨 → 户型水电 → 户型墙体",
      "zh-Hant": "左軌 → 戶型水電 → 戶型牆體",
      ja: "左レール → 間取・設備 → 間取・壁",
    },
    desc: {
      en: "Drop a developer PDF, screenshot or CAD DXF plan, trace a known wall length to lock true scale, review load-bearing walls and set compass north.",
      "zh-Hans": "拖入开发商 PDF、手机拍图或 CAD DXF，量一段已知墙长即可锁定真实比例尺，审核承重墙拆改并标定正北朝向。",
      "zh-Hant": "拖入發展商 PDF、手機拍圖或 CAD DXF，量一段已知牆長即可鎖定真實比例尺，審核承重牆拆改並標定正北朝向。",
      ja: "販売図面PDFやDXFを取り込み、既知の壁長で実寸を校正。耐力壁の確認と方位（北向き）設定まで完了します。",
    },
    tags: [
      { en: "JPG / PNG / PDF / DXF", "zh-Hans": "JPG/PNG/PDF/DXF", "zh-Hant": "JPG/PNG/PDF/DXF", ja: "JPG/PNG/PDF/DXF" },
      { en: "Scale Calibration", "zh-Hans": "比例尺标定", "zh-Hant": "比例尺標定", ja: "縮尺校正" },
      { en: "North Compass", "zh-Hans": "正北朝向", "zh-Hant": "正北朝向", ja: "方位設定" },
    ],
  },
  {
    id: "mep-design",
    category: "plan",
    icon: "bolt",
    title: {
      en: "Electrical Circuits, Plumbing & Hydronic Heating",
      "zh-Hans": "强弱电回路、给排水与全屋地暖设计",
      "zh-Hant": "強弱電迴路、給排水與全屋地暖設計",
      ja: "電気回路・給排水・床暖房設計",
    },
    where: {
      en: "Left Rail → Plan & MEP → Origins / MEP Design",
      "zh-Hans": "左轨 → 户型水电 → 水电标点 / 水电电路",
      "zh-Hant": "左軌 → 戶型水電 → 水電標點 / 水電電路",
      ja: "左レール → 間取・設備 → 設備起点 / 電気・配管",
    },
    desc: {
      en: "Place distribution panels, water mains and soil stacks once; Kanshan routes circuits, sockets, cold/hot pipes and floor heating loops by local voltage & code.",
      "zh-Hans": "标出强电箱、入户水阀与立管位置后，自动按当地电压与规范规划照明/空调/厨卫回路、冷热水管与地暖分集水器盘管。",
      "zh-Hant": "標出強電箱、入戶水閥與立管位置後，自動按當地電壓與規範規劃照明/冷氣/廚衛迴路、冷熱水管與地暖盤管。",
      ja: "分電盤と給排水の起点を指定すると、各国の電圧・基準に沿った電気回路・配管・床暖ループを自動生成します。",
    },
    tags: [
      { en: "Breaker Schedule", "zh-Hans": "配电箱回路", "zh-Hant": "配電箱迴路", ja: "分電盤回路" },
      { en: "Cold/Hot & Drain", "zh-Hans": "给排水走管", "zh-Hant": "給排水走管", ja: "給水・排水" },
      { en: "Floor Heating", "zh-Hans": "全屋水地暖", "zh-Hant": "全屋水地暖", ja: "温水床暖房" },
    ],
  },
  {
    id: "xray-cutaway",
    category: "plan",
    icon: "cutaway",
    title: {
      en: "3D MEP X-Ray & Wall Cutaway Inspection",
      "zh-Hans": "3D 水电透视 (X-Ray) 与墙体剖切视图",
      "zh-Hant": "3D 水電透視 (X-Ray) 與牆體剖切視圖",
      ja: "3D 設備X線透視＆壁カットアウェイ",
    },
    where: {
      en: "Canvas Bottom Bar → ⚡ X-Ray / ◫ Cutaway",
      "zh-Hans": "画布底部工具栏 → ⚡ 透视 / ◫ 剖切",
      "zh-Hant": "畫布底部工具列 → ⚡ 透視 / ◫ 剖切",
      ja: "キャンバス下部バー → ⚡ 透視 / ◫ 断面",
    },
    desc: {
      en: "See concealed power, data, water and heating lines right through semi-transparent walls in 3D/2D so contractors never drill into buried pipes.",
      "zh-Hans": "在 3D / 2D 画布中一键透视墙内强弱电与冷热水管线，并支持墙体剖切查看细节，装修打孔与水电交底不再盲猜。",
      "zh-Hant": "在 3D / 2D 畫布中一鍵透視牆內強弱電與冷熱水管線，並支援牆體剖切查看細節，裝修鑽孔與水電交底不再盲猜。",
      ja: "壁裏の配線・給排水・床暖ルートを3D空間で透視確認。施工時の配管破損トラブルを未然に防ぎます。",
    },
    tags: [
      { en: "3D Pipe X-Ray", "zh-Hans": "3D 管线透视", "zh-Hant": "3D 管線透視", ja: "3D配管透視" },
      { en: "Wall Cutaway", "zh-Hans": "墙体剖切", "zh-Hant": "牆體剖切", ja: "壁カット表示" },
      { en: "2D / 3D Sync", "zh-Hans": "2D/3D 同步", "zh-Hant": "2D/3D 同步", ja: "2D/3D連動" },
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
      en: "720° Multi-Room Tour, AI 10s Render, Virtual Staging & Walkthrough / MEP Video",
      "zh-Hans": "720° 漫游、AI 10 秒快渲（局部重绘）、毛坯照翻新与水电生长视频",
      "zh-Hant": "720° 漫遊、AI 10 秒快渲（局部重繪）、毛坯照翻新與水電生長影片",
      ja: "720°ツアー、AI 10秒レンダリング（部分再描画）、現況改装＆設備成長動画",
    },
    where: {
      en: "Topbar Viewport → 720° Tour / Render Studio",
      "zh-Hans": "顶栏视口 → 720° 漫游 / 效果图工作室",
      "zh-Hant": "頂欄視口 → 720° 漫遊 / 效果圖工作室",
      ja: "上部ビュー切替 → 720°ツアー / パーススタジオ",
    },
    desc: {
      en: "Walk rooms via 720° doorway hotspots, generate geometry-constrained AI 10-second photoreal renders with brush-mask local redraw, transform bare raw-room photos via Virtual Staging with matched cost ranges, and export smooth Catmull-Rom walkthrough or 5-stage MEP growth videos right in the browser.",
      "zh-Hans": "一键进入 720° 全景热点穿梭看房；在效果图工作室体验几何约束 AI 10 秒快渲与笔刷涂抹局部重绘、上传毛坯实拍图一键翻新并联动主材造价，更可直接在浏览器录制导出平滑漫游与 5 阶段水电生长动画视频 (.webm)。",
      "zh-Hant": "一鍵進入 720° 全景熱點穿梭睇樓；在效果圖工作室體驗幾何約束 AI 10 秒快渲與筆刷塗抹局部重繪、上傳毛坯實拍圖一鍵翻新並聯動主材造價，更可直接在瀏覽器錄製匯出平滑漫遊與 5 階段水電生長動畫影片 (.webm)。",
      ja: "720°ドアホットスポット散策に加え、パーススタジオではジオメトリ制約AI 10秒レンダリング＆ブラシ部分再描画、スケルトン写真の一括改装（概算連動）、ブラウザ直結のウォークスルー＆5段階設備成長動画(.webm)書き出しに対応。",
    },
    tags: [
      { en: "AI 10s Render & Inpaint", "zh-Hans": "AI 10 秒快渲/重绘", "zh-Hant": "AI 10 秒快渲/重繪", ja: "AI 10秒描画・部分修正" },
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
    id: "ai-copilot-mcp",
    category: "budget",
    icon: "terminal",
    title: {
      en: "Master Kanshan AI Copilot & Local MCP Bridge",
      "zh-Hans": "看山师傅 AI 副驾与本地 MCP 外部 AI 联动",
      "zh-Hant": "看山師傅 AI 副駕與本地 MCP 外部 AI 聯動",
      ja: "看山AIコパイロット＆ローカルMCP外部AI連携",
    },
    where: {
      en: "Canvas Bottom-Left → Master Kanshan AI / Local MCP",
      "zh-Hans": "画布左下角 → 看山师傅 AI 副驾 / 本地 MCP",
      "zh-Hant": "畫布左下角 → 看山師傅 AI 副駕 / 本地 MCP",
      ja: "キャンバス左下 → 看山AI / ローカルMCP",
    },
    desc: {
      en: "Talk naturally to furnish specific rooms, swap styles, inspect compliance or audit quotes — or run the local MCP server to connect Claude / Cursor directly to your project.",
      "zh-Hans": "像跟靠谱设计师聊天一样直接下达指令（支持勾选房间范围局部修改），还能通过本地 MCP 协议把户型、算料与预算工具接入 Claude / Cursor。",
      "zh-Hant": "像跟靠譜設計師聊天一樣直接下達指令（支援勾選房間範圍局部修改），還能通過本地 MCP 協議把戶型、算料與預算工具接入 Claude / Cursor。",
      ja: "自然言語で部屋のコーディネートや予算調整を依頼可能。ローカルMCPサーバー経由でClaude/Cursorからも操作できます。",
    },
    tags: [
      { en: "Room-Scoped Chat", "zh-Hans": "单房范围限定", "zh-Hant": "單房範圍限定", ja: "部屋単位の指示" },
      { en: "Local MCP", "zh-Hans": "本地 MCP", "zh-Hant": "本地 MCP", ja: "ローカルMCP" },
      { en: "Live Tool Trace", "zh-Hans": "实时工具改图", "zh-Hant": "即時工具改圖", ja: "ツール実行連動" },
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
    id: "faq-mcp",
    question: {
      en: "How can I connect external AI tools like Claude Desktop or Cursor via local MCP?",
      "zh-Hans": "如何通过本地 MCP 把看山的户型、算料与预算能力接入 Claude / Cursor 等外部 AI？",
      "zh-Hant": "如何通過本地 MCP 把看山的戶型、算料與預算能力接入 Claude / Cursor 等外部 AI？",
      ja: "ローカルMCPを使ってClaude DesktopやCursorなどの外部AIと連携するにはどうすればよいですか？",
    },
    answer: {
      en: "Run `npm run mcp` in the project directory (or point your MCP client's stdio config to `npx tsx scripts/mcp-server.ts`). External AI assistants immediately gain structured tools to inspect room geometry, run spatial clearance & tiling checks, update finishes/cabinets and compute landed budgets directly against your local SQLite design database.",
      "zh-Hans": "在项目目录运行 `npm run mcp`（或在 Claude Desktop / Cursor 的 MCP stdio 配置中指向 `npx tsx scripts/mcp-server.ts`）。接入后，外部 AI 即可直接调用看山的结构化工具读取房间几何尺寸、执行净空与排砖体检、修改方案并实时核算落地总价，且数据全部保存在本地。",
      "zh-Hant": "在項目目錄執行 `npm run mcp`（或在 Claude Desktop / Cursor 的 MCP stdio 設定中指向 `npx tsx scripts/mcp-server.ts`）。接入後，外部 AI 即可直接呼叫看山的結構化工具讀取房間幾何尺寸、執行淨空與排磚體檢、修改方案並即時核算落地總價，且數據全部保存在本地。",
      ja: "プロジェクト内で `npm run mcp` を起動するか、Claude Desktop / Cursor の MCP stdio 設定に `npx tsx scripts/mcp-server.ts` を登録してください。外部AIから間取り検証・タイル積算・予算計算ツールをローカルDBに対して直接呼び出せます。",
    },
  },
];
