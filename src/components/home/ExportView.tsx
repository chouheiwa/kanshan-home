// 方案导出页：给业主的采购清单（界面语言）+ 给工厂的询价单（简体中文）。可打印成 PDF。
// 两种模式：
//   owner  /d/<方案id>：业主自己看，有询价单、回价链接、返回设计、发到知乎；「分享」按钮复制的是只读链接。
//   share  /s/<只读 token>：发给家人朋友看，只读。不显示方案 id、返回设计、询价单（里面有工厂回价 token）和知乎发布入口。
import { headers } from "next/headers";
import { findShareToken, issuedRfqsForDesign, loadHome } from "@/lib/home/store";
import { designFloorplan } from "@/lib/home/floorplan";
import { findItem } from "@/lib/home/catalog";
import { CLASS_LABEL } from "@/lib/home/electric/labels";
import { electricalPlan } from "@/lib/home/electric/plan";
import { buildMepHandoverSheet } from "@/lib/home/electric/handover";
import { heatingPlan } from "@/lib/home/heating"; // Stage 7
import { computeHvacPlan } from "@/lib/home/hvac"; // Item #160
import { resolveMepOrigins } from "@/lib/home/mep/origins";
import { WIFI_TOPOLOGY_META } from "@/lib/home/mep/wifiHeatmap";
import { buildMepBom } from "@/lib/home/mepBom";
import { plumbingPlan } from "@/lib/home/plumbing/plan";
import { computeThemeCostBreakdown } from "@/lib/home/themes/apply";
import { findMarket, isDomesticMarket } from "@/lib/home/markets";
import { report } from "@/lib/home/budget";
import { explainBudget, explainRange } from "@/lib/home/budgetExplain";
import { resolveLevelFloorplan } from "@/lib/home/levels";
import { buildSheetPackSummary } from "@/lib/home/plan2d/sheetPack";
import { buildRfqs, collectFloorPackingMarks } from "@/lib/home/rfq";
import { buildTimeline, STEP_LABEL, timelineSummary } from "@/lib/home/timeline";
import { arrivalChecklist, QC_GENERAL, qcChecklist } from "@/lib/home/checklists";
import { reviewQuote } from "@/lib/home/quotes";
import { shareArticle } from "@/lib/home/share";
import { fmtArea, fmtDims, fmtRoomLen, fmtVolume, unitsOf } from "@/lib/home/units";
import { fmtTileSize, tilingPlan } from "@/lib/home/tiling";
import { termsIn } from "@/lib/home/glossary";
import { listJobs } from "@/lib/home/aiRender/store"; // Stage 10
import { LANGS, type Design, type Lang } from "@/lib/home/types";
import { resolveServerLang } from "@/lib/i18nServer";
import { CopyButton, ExportPlanButtons, PrintButton, ShareButton } from "@/components/home/ExportActions";
import { ExportRfqSection } from "@/components/home/ExportRfqSection";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { ShareTourSection } from "@/components/home/ShareTourSection"; // Stage 7 + Item #170
import { RoomElevationPanel } from "@/components/home/RoomElevationPanel"; // Item #170
import { PublishToZhihu, ZHIHU_S3_FEEDBACK_LABEL, ZHIHU_S3_PLAZA_FEEDBACK_URL, ZhihuQuestions } from "@/components/home/ZhihuBits";
import { ZhihuSharePostEntryCard } from "@/components/home/ZhihuSharePostModal";
import { FeedbackWidget } from "@/components/home/Feedback";
import { advisoriesForMarket } from "@/lib/home/advisory";
import { anchorsForMarket } from "@/lib/home/anchors";
import { T } from "@/components/home/i18n";
import { QuoteGloss } from "@/components/home/QuoteGloss";
import { Kanshan } from "@/components/home/Kanshan";
import { KanshanLogo } from "@/components/home/KanshanLogo";
import { LangLinkDropdown } from "@/components/home/ui";
import { FactoryFulfillmentCard } from "@/components/home/FactoryFulfillmentCard";


const L = {
  title: { en: "Furnishing plan", "zh-Hans": "全屋家具方案", "zh-Hant": "全屋傢俬方案", ja: "家具プラン" },
  titleDesign: { en: "Whole-home design & takeoff plan", "zh-Hans": "全屋设计与算量方案", "zh-Hant": "全屋設計與算量方案", ja: "住まい全体デザイン・積算プラン" },
  designOnlySummary: {
    en: "Custom cabinetry / hard-decor takeoff configured (no loose furniture added yet). You can export the 6-sheet drawings, CAD files, and BOM below.",
    "zh-Hans": "当前方案已配置全屋硬装 / 定制柜与算量清单（暂未添加散装活动家具），可直接导出 6 联施工图、CAD 与算料表。",
    "zh-Hant": "目前方案已配置全屋硬裝 / 訂造櫃與算量清單（暫未加入散裝活動傢俬），可直接匯出 6 聯施工圖、CAD 與算料表。",
    ja: "造作収納・内装積算が設定済みです（置き家具は未追加）。下の6面施工図・CAD・資材積算をそのまま書き出せます。",
  },
  cabinetsConfigured: { en: "Custom cabinets", "zh-Hans": "定制柜", "zh-Hant": "訂造櫃", ja: "造作収納" },
  brandFull: {
    en: "Kanshan Home · AI 3D Interior Design & Foshan Direct",
    "zh-Hans": "看山家装：AI 3D全屋设计与佛山直采",
    "zh-Hant": "看山家裝：AI 3D全屋設計與佛山直採",
    ja: "看山ホーム：AI 3D全室設計＆仏山工場直採",
  },
  by: { en: "Planned with Kanshan", "zh-Hans": "看山师傅出品", "zh-Hant": "看山師傅出品", ja: "看山と一緒に作成" },
  print: { en: "Save as PDF", "zh-Hans": "保存为 PDF", "zh-Hant": "存成 PDF", ja: "PDFで保存" },
  exportDxf: { en: "Export DXF", "zh-Hans": "导出 DXF", "zh-Hant": "匯出 DXF", ja: "DXF出力" },
  exportMarkedPdf: { en: "Export Annotated PDF", "zh-Hans": "导出标注 PDF", "zh-Hant": "匯出標註 PDF", ja: "寸法入りPDF" },
  exportPackPdf: { en: "6-Sheet Pack (PDF)", "zh-Hans": "导出 6 联施工图 (PDF)", "zh-Hant": "匯出 6 聯施工圖 (PDF)", ja: "6面施工図セット (PDF)" }, // Stage 7
  exportPackDxf: { en: "6-Sheet Pack (DXF)", "zh-Hans": "导出 6 联施工图 (DXF)", "zh-Hant": "匯出 6 聯施工圖 (DXF)", ja: "6面施工図セット (DXF)" }, // Stage 7
  villaTitle: {
    en: "Whole-Villa Per-Floor Budget & Foshan 40HQ Floor-Tagged Packing Manifest",
    "zh-Hans": "整栋分层预算与佛山 40HQ 分箱装箱单",
    "zh-Hant": "整棟分層預算與佛山 40HQ 分箱裝箱單",
    ja: "建物全体 階別予算＆仏山 40HQ 階別梱包マニフェスト",
  },
  villaPackBadge: {
    en: "Multi-Floor 2D Pack PDF/DXF Ready (per-floor A-01/A-02 + A-STAIR / A-VOID CAD layers)",
    "zh-Hans": "2D 施工图已自动扩展为多层全套图纸（按楼层拆分 A-01/A-02，含楼梯 A-STAIR 与挑空 A-VOID 图层）",
    "zh-Hant": "2D 施工圖已自動擴展為多層全套圖紙（按樓層拆分 A-01/A-02，含樓梯 A-STAIR 與挑空 A-VOID 圖層）",
    ja: "多層2D施工図PDF/DXF対応（各階A-01/A-02展開＋A-STAIR・A-VOIDレイヤー出力）",
  },
  villaColFloor: { en: "Floor", "zh-Hans": "楼层", "zh-Hant": "樓層", ja: "階" },
  villaColArea: { en: "Area", "zh-Hans": "面积", "zh-Hant": "面積", ja: "面積" },
  villaColFurn: { en: "Furniture", "zh-Hans": "家具件数", "zh-Hant": "傢俬件數", ja: "家具数" },
  villaColCab: { en: "Cabinets", "zh-Hans": "定制柜", "zh-Hant": "訂造櫃", ja: "造作収納" },
  villaColStair: { en: "Staircase", "zh-Hans": "楼梯造价", "zh-Hant": "樓梯造價", ja: "階段費" },
  villaColCbm: { en: "Volume (CBM)", "zh-Hans": "体积 CBM", "zh-Hant": "體積 CBM", ja: "体積 CBM" },
  villaColSub: { en: "Floor Subtotal", "zh-Hans": "分层小计", "zh-Hant": "分層小計", ja: "階別小計" },
  villaTotalRow: { en: "Whole-Building Total", "zh-Hans": "整栋合计", "zh-Hant": "整棟合計", ja: "建物合計" },
  villaMarksTitle: {
    en: "Foshan Floor-Tagged Carton Packing Marks (sorted B1 → 1F → 2F → 3F)",
    "zh-Hans": "佛山车间分层分箱唛头示例（按 B1 → 1F → 2F → 3F 排序，到港直达楼层）",
    "zh-Hant": "佛山車間分層分箱嘜頭示例（按 B1 → 1F → 2F → 3F 排序，到港直達樓層）",
    ja: "仏山工場 階別梱包マーク例（B1→1F→2F→3F順・現地搬入ミス防止）",
  },
  villaBestBadge: { en: "Optimal", "zh-Hans": "推荐最优", "zh-Hant": "推薦最優", ja: "最適推奨" },
  villaLclLabel: { en: "LCL Shared Container", "zh-Hans": "LCL 散货拼箱", "zh-Hant": "LCL 散貨拼箱", ja: "LCL 混載便" },
  villa20Label: { en: "20GP Container (28 CBM)", "zh-Hans": "20GP 普柜 (28 CBM)", "zh-Hant": "20GP 普櫃 (28 CBM)", ja: "20GP コンテナ (28 CBM)" },
  villa40Label: { en: "40HQ High Cube (68 CBM)", "zh-Hans": "40HQ 高柜 (68 CBM)", "zh-Hant": "40HQ 高櫃 (68 CBM)", ja: "40HQ ハイキューブ (68 CBM)" },
  cadMenu: { en: "Drawings & CAD", "zh-Hans": "施工图 / CAD", "zh-Hant": "施工圖 / CAD", ja: "施工図・CAD" },
  tourHeading: { en: "720° Multi-Room Interactive Tour", "zh-Hans": "720° 多房间热点漫游", "zh-Hant": "720° 多房間熱點漫遊", ja: "720° マルチルーム体験ツアー" }, // Stage 7
  share: { en: "Copy share link", "zh-Hans": "复制分享链接", "zh-Hant": "複製分享連結", ja: "共有リンクをコピー" },
  revokeShare: { en: "Revoke link", "zh-Hans": "撤销分享链接", "zh-Hant": "撤銷分享連結", ja: "共有リンクを無効化" },
  revokedShare: { en: "Link reset ✓", "zh-Hans": "旧链接已失效 ✓", "zh-Hant": "舊連結已失效 ✓", ja: "リンクを更新しました ✓" },
  copied: { en: "Copied ✓", "zh-Hans": "已复制 ✓", "zh-Hant": "已複製 ✓", ja: "コピーしました ✓" },
  studio: { en: "Edit in studio", "zh-Hans": "返回设计", "zh-Hant": "返回設計", ja: "デザインを編集" },
  shipTo: { en: "Ship to", "zh-Hans": "送到", "zh-Hant": "送到", ja: "配送先" },
  total: { en: "Estimated landed cost", "zh-Hans": "预计到岸总价", "zh-Hant": "預計到岸總價", ja: "到着までの概算費用" },
  goods: { en: "Furniture (ex-factory)", "zh-Hans": "家具出厂价", "zh-Hant": "傢俬出廠價", ja: "家具（工場出荷価格）" },
  freight: { en: "Sea freight + delivery", "zh-Hans": "海运 + 派送", "zh-Hant": "海運 + 派送", ja: "海上輸送＋配送" },
  duty: { en: "Import duty", "zh-Hans": "进口关税", "zh-Hant": "進口關稅", ja: "輸入関税" },
  tax: { en: "Sales tax", "zh-Hans": "销售税", "zh-Hant": "銷售稅", ja: "消費税等" },
  lead: { en: "Production + shipping", "zh-Hans": "生产 + 船期", "zh-Hant": "生產 + 船期", ja: "生産＋輸送" },
  days: { en: "days", "zh-Hans": "天", "zh-Hant": "日", ja: "日" },
  lcl: { en: "shared container (LCL)", "zh-Hans": "拼箱", "zh-Hant": "拼箱", ja: "混載（LCL）" },
  fcl: { en: "own 20ft container", "zh-Hans": "20 尺整柜", "zh-Hant": "20 尺整櫃", ja: "20ftコンテナ貸切" },
  items: { en: "Shopping list", "zh-Hans": "采购清单", "zh-Hant": "採購清單", ja: "購入リスト" },
  item: { en: "Item", "zh-Hans": "品名", "zh-Hant": "品名", ja: "品名" },
  qty: { en: "Qty", "zh-Hans": "数量", "zh-Hant": "數量", ja: "数量" },
  size: { en: "Size (cm)", "zh-Hans": "尺寸（cm）", "zh-Hant": "尺寸（cm）", ja: "サイズ（cm）" },
  sizeIn: { en: "Size (in)", "zh-Hans": "尺寸（英寸）", "zh-Hant": "尺寸（英寸）", ja: "サイズ（in）" },
  glossary: { en: "Jargon in plain words", "zh-Hans": "术语白话", "zh-Hant": "術語白話", ja: "用語をやさしく" },
  origin: { en: "Made in", "zh-Hans": "产地", "zh-Hant": "產地", ja: "産地" },
  unit: { en: "Unit", "zh-Hans": "单价", "zh-Hant": "單價", ja: "単価" },
  sub: { en: "Subtotal", "zh-Hans": "小计", "zh-Hant": "小計", ja: "小計" },
  renders: { en: "Renders", "zh-Hans": "效果图", "zh-Hant": "效果圖", ja: "パース" },
  checks: { en: "Check before you order", "zh-Hans": "下单前要注意", "zh-Hant": "落單前要留意", ja: "発注前のチェック" },
  zhihu: { en: "Real experience from Zhihu", "zh-Hans": "知乎上的真实经验", "zh-Hant": "知乎上嘅真實經驗", ja: "知乎の実体験" },
  steps: { en: "How to order", "zh-Hans": "如何下单", "zh-Hant": "點樣落單", ja: "発注の流れ" },
  rfq: { en: "Requests for quotation (to factories, in Chinese)", "zh-Hans": "询价单（发给工厂，简体中文）", "zh-Hant": "詢價單（發俾工廠，簡體中文）", ja: "見積依頼書（工場向け・中国語）" },
  rfqHint: {
    en: "Copy each one and send it to the factory on WeChat or by email.",
    "zh-Hans": "逐张复制，通过微信或邮件发给工厂。",
    "zh-Hant": "逐張複製，用微信或者電郵發俾工廠。",
    ja: "それぞれコピーして、WeChatやメールで工場に送ってください。",
  },
  copy: { en: "Copy RFQ", "zh-Hans": "复制询价单", "zh-Hant": "複製詢價單", ja: "コピー" },
  empty: { en: "No furniture yet — go back to the studio and design first.", "zh-Hans": "还没有家具，请先回去设计。", "zh-Hant": "未有傢俬，返去設計先。", ja: "まだ家具がありません。先にデザインしてください。" },
  inland: { en: "Trucking + export customs", "zh-Hans": "国内拖车 + 出口报关", "zh-Hant": "內地拖車 + 出口報關", ja: "国内陸送＋輸出通関" },
  insurance: { en: "Cargo insurance", "zh-Hans": "货运险", "zh-Hant": "貨運保險", ja: "貨物保険" },
  assembly: { en: "Assembly at home", "zh-Hans": "上门安装", "zh-Hant": "上門安裝", ja: "組立設置" },
  fclOwn: { en: "own container", "zh-Hans": "整柜", "zh-Hant": "整櫃", ja: "貸切コンテナ" },
  range: { en: "Likely range", "zh-Hans": "可能区间", "zh-Hant": "可能區間", ja: "想定レンジ" },
  retail: { en: "Similar at local retailers", "zh-Hans": "本地零售同类", "zh-Hant": "本地零售同類", ja: "現地小売の同等品" },
  save: { en: "Save about", "zh-Hans": "约省", "zh-Hant": "大約慳", ja: "節約の目安" },
  timeline: { en: "Move-in timeline", "zh-Hans": "入住时间线", "zh-Hant": "入伙時間線", ja: "入居スケジュール" },
  quotes: { en: "Factory quotes, checked", "zh-Hans": "工厂回价审阅", "zh-Hant": "工廠回價審閱", ja: "工場見積のチェック" },
  noQuotes: { en: "No factory replies yet. Send the RFQs below with the reply link.", "zh-Hans": "还没有工厂回价。把下面的询价单连同回价链接发给工厂。", "zh-Hant": "未有工廠回價。將下面嘅詢價單連同回價連結發俾工廠。", ja: "工場からの返信はまだありません。下の見積依頼書を返信リンク付きで送ってください。" },
  qc: { en: "Inspection checklist (for the factory / inspector, in Chinese)", "zh-Hans": "验货清单（发给工厂 / 验货员）", "zh-Hant": "驗貨清單（發俾工廠 / 驗貨員，簡體中文）", ja: "検品チェックリスト（工場・検品員向け・中国語）" },
  arrival: { en: "When it arrives", "zh-Hans": "到货验收", "zh-Hant": "到貨驗收", ja: "到着時の確認" },
  shareStory: { en: "Share your story (Zhihu / Xiaohongshu)", "zh-Hans": "分享配家实录（知乎 / 小红书）", "zh-Hant": "分享配傢俬實錄（知乎 / 小紅書）", ja: "体験記をシェア（知乎・小紅書）" },
  shareHint: { en: "A ready-to-post write-up with your numbers and the Zhihu quotes. Edit before posting.", "zh-Hans": "一篇带数字和知乎引用的实录草稿，发布前可以再改。", "zh-Hant": "一篇有數字同知乎引用嘅實錄草稿，發佈前可以再改。", ja: "数字と知乎の引用入りの下書きです。投稿前に編集できます。" },
  copyArticle: { en: "Copy article", "zh-Hans": "复制文章", "zh-Hant": "複製文章", ja: "記事をコピー" },
  reply: { en: "Factory reply form", "zh-Hans": "工厂在线回价", "zh-Hant": "工廠網上回價", ja: "工場の返信フォーム" },
  tilingTitle: { en: "Tiling & material BOM", "zh-Hans": "铺砖与主材算料清单", "zh-Hant": "鋪磚與主材算料清單", ja: "タイル割付・資材積算" },
  tilingRoom: { en: "Room", "zh-Hans": "空间", "zh-Hant": "空間", ja: "部屋" },
  tilingSpec: { en: "Spec & size", "zh-Hans": "规格编号与尺寸", "zh-Hant": "規格編號與尺寸", ja: "仕様コード・寸法" },
  tilingNet: { en: "Net area", "zh-Hans": "净面积", "zh-Hant": "淨面積", ja: "正味面積" },
  tilingBuyBoxes: { en: "Buy / Boxes", "zh-Hans": "采购片数 / 箱数", "zh-Hant": "採購塊數 / 箱數", ja: "購入枚数 / 箱数" },
  tilingGrout: { en: "Grout", "zh-Hans": "美缝", "zh-Hant": "美縫", ja: "目地" },
  tilingFloor: { en: "Floor", "zh-Hans": "地面", "zh-Hant": "地面", ja: "床" },
  tilingWall: { en: "Wall", "zh-Hans": "墙面", "zh-Hant": "牆面", ja: "壁" },
  tilingSkirting: { en: "Skirting", "zh-Hans": "踢脚线", "zh-Hant": "腳線", ja: "巾木" },
  tilingThresholds: { en: "Thresholds", "zh-Hans": "过门石", "zh-Hant": "過門石", ja: "沓摺" },
  tilingStrips: { en: "Transition strips", "zh-Hans": "压边条", "zh-Hant": "壓邊條", ja: "見切り材" },
  tilingAdhesive: { en: "Adhesive", "zh-Hans": "瓷砖胶", "zh-Hant": "瓷磚膠", ja: "接着剤" },
  tilingTubes: { en: "tubes", "zh-Hans": "组", "zh-Hant": "支", ja: "本" },
  tilingBags: { en: "bags", "zh-Hans": "袋", "zh-Hant": "袋", ja: "袋" },
  tilingPcs: { en: "pcs", "zh-Hans": "片", "zh-Hant": "塊", ja: "枚" },
  tilingBoxes: { en: "boxes", "zh-Hans": "箱", "zh-Hant": "箱", ja: "箱" },
  tilingReused: { en: "Offcuts reused", "zh-Hans": "余料复用省砖", "zh-Hant": "餘料復用慳磚", ja: "端材再利用" },
  tilingDrills: { en: "MEP drill holes", "zh-Hans": "水钻打孔", "zh-Hant": "水鑽開孔", ja: "設備穴あけ" },
  tilingTotalBuy: { en: "Total buy", "zh-Hans": "建议采购总计", "zh-Hant": "建議採購總計", ja: "購入目安合計" },
  mepTitle: {
    en: "MEP Engineering Circuit Schedule & Priced BOM",
    "zh-Hans": "水电暖通工程回路表与报价清单",
    "zh-Hant": "水電暖通工程迴路表與報價清單",
    ja: "電気・給排水・空調 回路表および見積明細",
  },
  mepStandard: { en: "Regional standard", "zh-Hans": "执行规范", "zh-Hant": "執行規範", ja: "適用規格" },
  mepRouting: { en: "Routing craft", "zh-Hans": "走线工艺", "zh-Hant": "走線工藝", ja: "配線方式" },
  mepInstall: { en: "Install method", "zh-Hans": "敷设方式", "zh-Hant": "敷設方式", ja: "施工方式" },
  mepAc: { en: "Air-con", "zh-Hans": "空调方案", "zh-Hant": "冷氣方案", ja: "空調方式" },
  mepSmart: { en: "Smart home", "zh-Hans": "智能配置", "zh-Hant": "智能配置", ja: "スマート化" },
  mepEstTotal: { en: "Estimated MEP total", "zh-Hans": "水电暖通预估总价", "zh-Hant": "水電暖通預估總價", ja: "設備概算合計" },
  mepCircuitTitle: { en: "DB Circuit Schedule", "zh-Hans": "配电箱回路表（DB Circuit Schedule）", "zh-Hant": "配電箱迴路表（DB Circuit Schedule）", ja: "分電盤回路表（DB Circuit Schedule）" },
  mepColCircuit: { en: "Circuit", "zh-Hans": "回路编号", "zh-Hant": "迴路編號", ja: "回路" },
  mepColPurpose: { en: "Purpose & Rooms", "zh-Hans": "用途", "zh-Hant": "用途", ja: "用途" },
  mepColBreaker: { en: "Breaker", "zh-Hans": "空开规格", "zh-Hant": "空開規格", ja: "ブレーカー" },
  mepColCable: { en: "Cable", "zh-Hans": "线径", "zh-Hant": "線徑", ja: "電線" },
  mepColRcd: { en: "30mA RCD", "zh-Hans": "30mA 漏保", "zh-Hant": "30mA 漏保", ja: "30mA 漏電" },
  mepColConduit: { en: "Conduit", "zh-Hans": "线管长度", "zh-Hant": "線管長度", ja: "配管長" },
  mepColLoad: { en: "Load (W)", "zh-Hans": "计算负荷 W", "zh-Hant": "計算負荷 W", ja: "負荷 W" },
  mepColDrop: { en: "Drop %", "zh-Hans": "压降 %", "zh-Hant": "壓降 %", ja: "電圧降下 %" },
  mepBomTitle: { en: "MEP Priced BOM Breakdown", "zh-Hans": "水电暖通分项报价表（MEP BOM）", "zh-Hant": "水電暖通分項報價表（MEP BOM）", ja: "設備項目別見積表（MEP BOM）" },
  mepColTrade: { en: "Trade", "zh-Hans": "工种", "zh-Hant": "工種", ja: "工種" },
  mepColCode: { en: "Code", "zh-Hans": "编码", "zh-Hant": "編碼", ja: "コード" },
  mepColItem: { en: "Item & Spec", "zh-Hans": "项目与规格", "zh-Hant": "項目與規格", ja: "項目・仕様" },
  mepColQty: { en: "Qty", "zh-Hans": "工程量", "zh-Hant": "工程量", ja: "数量" },
  mepColUnitRange: { en: "Unit range", "zh-Hans": "单价区间", "zh-Hant": "單價區間", ja: "単価目安" },
  mepColSubRange: { en: "Subtotal range", "zh-Hans": "小计区间", "zh-Hant": "小計區間", ja: "小計目安" },
  mepPlumbHeatTitle: { en: "Plumbing & Underfloor Heating Summary", "zh-Hans": "给排水与地暖配置摘要", "zh-Hant": "給排水與地暖配置摘要", ja: "給排水・床暖房構成サマリー" },
  mepColdPipe: { en: "Cold supply", "zh-Hans": "冷水管总长", "zh-Hant": "冷水管總長", ja: "給水管延長" },
  mepHotPipe: { en: "Hot supply", "zh-Hans": "热水管总长", "zh-Hant": "熱水管總長", ja: "給湯管延長" },
  mepDrainPipe: { en: "Drainage (DN50 / DN110)", "zh-Hans": "排水管（DN50 / DN110）", "zh-Hant": "排水管（DN50 / DN110）", ja: "排水管（DN50 / DN110）" },
  mepRisers: { en: "Vertical risers", "zh-Hans": "层间立管", "zh-Hant": "層間立管", ja: "縦管（ライザー）" },
  mepWaterHeater: { en: "Water heater", "zh-Hans": "热水器方案", "zh-Hant": "熱水爐方案", ja: "給湯器" },
  mepUfhZones: { en: "Underfloor heating", "zh-Hans": "地暖分区", "zh-Hant": "地暖分區", ja: "床暖房ゾーン" },
  mepUfhOff: { en: "Disabled", "zh-Hans": "未启用", "zh-Hant": "未啟用", ja: "未採用" },
  mepWholeHomeStrip: { en: "Whole-home estimate (incl. Hard-Decor, MEP & Tiling)", "zh-Hans": "整屋参考总预算（含基装顶墙、水电暖通、铺砖、定制柜与家具）", "zh-Hant": "整屋參考總預算（含基裝頂牆、水電暖通、鋪磚、訂造櫃與傢俬）", ja: "家全体の概算総額（内装・水電空調・タイル・収納・家具込み）" },
  mepBucketLabel: { en: "MEP (Elec/Plumb/HVAC)", "zh-Hans": "水电暖通 MEP", "zh-Hant": "水電暖通 MEP", ja: "水電・空調 MEP" },
  mepTradeElec: { en: "Electrical/HVAC", "zh-Hans": "强弱电/空调", "zh-Hant": "強弱電/冷氣", ja: "電気・空調" },
  mepTradePlumb: { en: "Plumbing", "zh-Hans": "给排水", "zh-Hant": "給排水", ja: "給排水" },
  mepTradeHeat: { en: "Heating", "zh-Hans": "地暖", "zh-Hant": "地暖", ja: "床暖房" },
  anchorsTitle: {
    en: "Verified Regulatory & Industry Anchors vs. Illustrative Boundaries",
    "zh-Hans": "真实法规/产业锚点 vs 示意参考边界",
    "zh-Hant": "真實法規/產業錨點 vs 示意參考邊界",
    ja: "実在する法規・業界基準 vs 参考価格の境界",
  },
  anchorVerifiedBadge: { en: "Verified Anchor", "zh-Hans": "真实锚点", "zh-Hant": "真實錨點", ja: "実在基準" },
  anchorBoundaryBadge: { en: "Illustrative Boundary", "zh-Hans": "示意边界", "zh-Hant": "示意邊界", ja: "参考境界" },
  disclaimer: {
    en: "Catalog, factories, prices, exchange rates, freight, duty and tax are sample data for demonstration. Always confirm with the factory, your freight forwarder and local regulations.",
    "zh-Hans": "目录、工厂、价格、汇率、运费、关税、税率均为示意数据，仅作演示。下单前请与工厂、货代确认，并核对当地法规。",
    "zh-Hant": "目錄、工廠、價格、匯率、運費、關稅、稅率均為示意數據，僅作演示。落單前請同工廠、貨代同當地法規確認。",
    ja: "カタログ・工場・価格・為替・送料・関税・税率はデモ用のサンプルです。発注前に工場・フォワーダー・現地規制で必ずご確認ください。",
  },
} satisfies Record<string, Record<Lang, string>>;

const STEPS: Record<Lang, string[]> = {
  en: [
    "Send each factory its RFQ below (WeChat or email). Ask for real photos and material samples.",
    "Compare quotes; confirm lead time, packaging and — for lamps — the local certification.",
    "Pay a deposit (typically 30%). Pick a freight forwarder for consolidation in Foshan / Guangzhou.",
    "Factories deliver to the consolidation warehouse; check the packing list and photos before loading.",
    "Pay the balance, ship, clear customs and arrange delivery + assembly at home.",
  ],
  "zh-Hans": [
    "把下面的询价单逐张发给对应工厂（微信或邮件），要求提供实拍照片和材料样板。",
    "比较报价，确认交期和包装；灯具要确认当地认证。",
    "支付定金（一般 30%），选一家货代在佛山／广州集货拼柜。",
    "工厂送货到集货仓，装柜前核对装箱单和照片。",
    "支付尾款、出货、清关，约好送货和安装。",
  ],
  "zh-Hant": [
    "將下面嘅詢價單逐張發俾對應工廠（微信或電郵），要求睇實拍同材料辦。",
    "比較報價，確認交期、包裝；燈具要確認當地認證。",
    "俾訂金（一般 30%），揀一間貨代喺佛山／廣州集貨拼櫃。",
    "工廠送貨去集貨倉，上櫃前核對裝箱單同相片。",
    "付尾數、出貨、清關，約好送貨同安裝。",
  ],
  ja: [
    "下の見積依頼書を各工場へ送付（WeChat・メール）。実物写真と素材サンプルを依頼。",
    "見積を比較し、納期・梱包・照明の現地認証を確認。",
    "手付金（通常30%）を支払い、仏山／広州で混載するフォワーダーを選定。",
    "工場から集荷倉庫へ納品。積込前にパッキングリストと写真を確認。",
    "残金支払い・出荷・通関の後、配送と組立を手配。",
  ],
};

const isCn = (code?: string | null) => isDomesticMarket(code);

const L_CN: Partial<Record<keyof typeof L, Record<Lang, string>>> = {
  villaTitle: {
    en: "Whole-Building Per-Floor Budget & Domestic Dedicated-Truck Dispatch Manifest",
    "zh-Hans": "整栋分层预算与国内专车发运单",
    "zh-Hant": "整棟分層預算與國內專車發運單",
    ja: "建物全体 階別予算＆中国国内チャーター便発送明細",
  },
  villaMarksTitle: {
    en: "Foshan Floor-Tagged Carton Labels (sorted B1 → 1F → 2F → 3F for direct floor delivery)",
    "zh-Hans": "佛山车间分层分箱标签示例（按 B1 → 1F → 2F → 3F 排序，入户直达楼层）",
    "zh-Hant": "佛山車間分層分箱標籤示例（按 B1 → 1F → 2F → 3F 排序，入戶直達樓層）",
    ja: "仏山工場 階別梱包ラベル例（B1→1F→2F→3F順・搬入先階を明記）",
  },
  villaLclLabel: { en: "Domestic LTL Dedicated Line", "zh-Hans": "国内专线零担物流", "zh-Hant": "國內專線零擔物流", ja: "中国国内混載便" },
  villa20Label: { en: "4.2m Box Truck (18 CBM)", "zh-Hans": "4.2m 厢式货车 (18 CBM)", "zh-Hant": "4.2m 廂式貨車 (18 CBM)", ja: "4.2m バン車 (18 CBM)" },
  villa40Label: { en: "6.8m Dedicated Truck (38 CBM)", "zh-Hans": "6.8m 专车货车 (38 CBM)", "zh-Hant": "6.8m 專車貨車 (38 CBM)", ja: "6.8m チャーター車 (38 CBM)" },
  total: {
    en: "Estimated whole-home budget (factory-direct + in-home installation)",
    "zh-Hans": "预计整屋总预算（工厂直采+入户安装）",
    "zh-Hant": "預計整屋總預算（工廠直採+入戶安裝）",
    ja: "家全体の概算総額（工場直買＋搬入設置込み）",
  },
  inland: {
    en: "Domestic dedicated-line logistics & carry-in",
    "zh-Hans": "国内专线物流与入户搬运",
    "zh-Hant": "國內專線物流與入戶搬運",
    ja: "国内専用便・搬入費",
  },
  freight: {
    en: "Domestic dedicated-line + delivery",
    "zh-Hans": "国内专线物流 + 入户",
    "zh-Hant": "國內專線物流 + 入戶",
    ja: "国内専用便＋搬入",
  },
  duty: {
    en: "Export customs & tax (¥0)",
    "zh-Hans": "国内直发 · 0 出口税费",
    "zh-Hant": "國內直發 · 0 出口稅費",
    ja: "輸出関税（国内直送 ¥0）",
  },
  lead: {
    en: "Production + domestic logistics",
    "zh-Hans": "排产+国内物流周期",
    "zh-Hant": "排產+國內物流週期",
    ja: "生産＋国内物流期間",
  },
  lcl: { en: "domestic LTL line", "zh-Hans": "国内专线拼车", "zh-Hant": "國內專線拼車", ja: "国内混載便" },
  fclOwn: { en: "domestic dedicated truck", "zh-Hans": "国内专车直达", "zh-Hant": "國內專車直達", ja: "国内チャーター便" },
  disclaimer: {
    en: "Catalog, factories, reference prices, domestic logistics and installation fees are sample data for demonstration. Confirm final quotes and lead times with the factory before ordering.",
    "zh-Hans": "目录、工厂、参考价、国内专线物流与上门安装费均为示意数据，仅作演示。下单前请与佛山工厂及物流核实最终报价与工期。",
    "zh-Hant": "目錄、工廠、參考價、國內專線物流與上門安裝費均為示意數據，僅作演示。落單前請與工廠及物流確認最終報價。",
    ja: "カタログ・工場・参考価格・国内物流・設置費はデモ用サンプルです。発注前に工場および運送会社へ最終見積をご確認ください。",
  },
};

const STEPS_CN: Record<Lang, string[]> = {
  en: [
    "Send each Foshan / GBA factory its RFQ below (WeChat or email). Ask for real photos, swatches, and ENF/E0 board reports.",
    "Compare factory quotes; confirm production lead time, packaging protection, and CCC (3C) certification for lighting.",
    "Pay a deposit (typically 30%) and confirm on-site final measurements for custom cabinets.",
    "Inspect factory photos/videos before dispatch; arrange domestic dedicated-line logistics with edge protection.",
    "Pay the balance, schedule carry-in delivery, and complete on-site installation & snagging inspection.",
  ],
  "zh-Hans": [
    "把下面的询价单逐张发给对应佛山 / 大湾区工厂（微信或邮件），索要实拍图、面料/木皮小样与 ENF/E0 环保检测报告。",
    "比较工厂回价，确认排产周期、防撞包装方案；灯具与带电件确认国家 CCC（3C）认证。",
    "支付定金（一般 30%），涉及全屋定制柜提前约好上门复尺并签字确认图纸。",
    "工厂完工后按验货清单发实拍视频核对，确认无误后安排国内家具专线物流发车。",
    "支付尾款、预约专车送货入户与师傅上门安装，验收合格后签收。",
  ],
  "zh-Hant": [
    "將下面嘅詢價單逐張發俾佛山／大灣區工廠，索取實拍圖、材料小樣同 ENF/E0 環保報告。",
    "比較工廠回價，確認排產周期同包裝；燈具確認國家 CCC（3C）認證。",
    "付訂金（一般 30%），全屋訂造櫃約好上門覆尺並確認圖紙。",
    "完工後按驗貨清單睇實拍確認，再安排國內專線物流發車。",
    "付尾款、預約送貨入戶同上門安裝，驗收無誤後簽收。",
  ],
  ja: [
    "下の見積依頼書を仏山・大湾区の各工場へ送り、実物写真・素材サンプル・ENF/E0環境証明を依頼します。",
    "見積を比較し、生産期間・梱包保護・照明器具のCCC（3C）認証を確認します。",
    "手付金（通常30%）を支払い、造作収納は現地最終採寸を確定します。",
    "出荷前に検品リスト沿った写真・動画を確認し、中国国内家具専用便を手配します。",
    "残金精算後、搬入と現地組立設置を行い検収を完了します。",
  ],
};

const STEP_LABEL_CN: Partial<Record<keyof typeof STEP_LABEL, Record<Lang, string>>> = {
  warehouse: { en: "Factory QA & dispatch prep", "zh-Hans": "厂区质检备货", "zh-Hant": "廠區質檢備貨", ja: "工場検品・出荷準備" },
  depart: { en: "Domestic line departs", "zh-Hans": "国内专线发车", "zh-Hant": "國內專線發車", ja: "国内専用便出発" },
  arrive: { en: "Arrives at city hub", "zh-Hans": "抵达同城配送站", "zh-Hant": "抵達同城配送站", ja: "市内配送拠点到着" },
  deliver: { en: "Carry-in delivery & installation", "zh-Hans": "送货入户与上门安装", "zh-Hant": "送貨入戶與上門安裝", ja: "搬入・組立設置" },
};

const QC_GENERAL_CN = [
  "按询价单逐项核对型号、数量与环保等级（ENF/E0 检测报告），每款至少实拍 1 件复核。",
  "尺寸：长宽高与询价单规格相差不超过 ±5mm，拍卷尺对着实物的照片。",
  "颜色和材质：与确认过的面料 / 木皮小样同光源对比拍照。",
  "表面：无划痕、裂纹、鼓包、色差、漆面流挂；柜体封边与拼缝平整。",
  "包装：加厚五层瓦楞纸箱、防撞护角与珍珠棉；外箱标签写明订单号、房间与楼层；发运清单与实物一致。",
  "易碎件（岩板 / 玻璃 / 大理石）加打木架保护，拍打包过程照片留档。",
  "发车前把以上照片发给业主远程确认，业主书面确认后再付尾款安排国内专线发运。",
];

const ARRIVAL_CN: Record<Lang, (n: number, boxes: number) => string[]> = {
  en: (n, boxes) => [
    `Before signing, count all cartons against the dispatch list (about ${boxes} cartons for ${n} items) and photograph any damaged carton on the spot.`,
    "Record an uncut unboxing video for every carton as evidence for carrier or factory after-sales.",
    "Check dimensions, colour, hardware, and fittings against the shopping list.",
    "Power-test all 220V lamps and electrical items before the installer leaves.",
    "Report any transit damage to the domestic carrier and factory within 48 hours with photos and unboxing video.",
    "Keep spare hardware & touch-up pen, arrange packaging/crate disposal at the compound's designated spot, and ventilate new cabinets/furniture for 7–14 days.",
  ],
  "zh-Hans": (n, boxes) => [
    `签收前按发运清单逐箱点数（${n} 件家具约 ${boxes} 箱），外箱压损、受潮的当场拍照并在物流签收单注明。`,
    "每一箱拆箱拍连续视频，不剪辑——作为国内专线物流保价理赔或工厂补件依据。",
    "对着采购清单量尺寸，核对颜色、五金、板材环保标识及安装配件是否齐全。",
    "灯具和带电产品（220V 国标）在安装师傅离开前逐件通电测试。",
    "发现磕碰或破损，48 小时内带照片、开箱视频和发运单联系国内专线物流与工厂客服处理补发。",
    "留好备用螺丝、脚垫与补漆笔，确认拆箱木架及纸箱清运至小区物业指定堆放点；新品安装后建议开窗通风散味 7–14 天再入住。",
  ],
  "zh-Hant": (n, boxes) => [
    `簽收前按發運清單逐箱點數（${n} 件傢俬約 ${boxes} 箱），外箱壓損當場影相註明。`,
    "拆箱拍連續影片，作為物流保價理賠或工廠補件憑證。",
    "對照清單核對尺寸、顏色、五金及配件是否齊全。",
    "燈具及帶電產品喺安裝師傅離開前通電測試。",
    "發現破損於 48 小時內聯絡國內專線物流與工廠客服處理。",
    "留好備用配件，包裝木架清運至小區指定垃圾點，通風散味 7–14 日後入住。",
  ],
  ja: (n, boxes) => [
    `受領前に発送明細と箱数を照合し（家具 ${n} 点・約 ${boxes} 箱）、破損がある箱は写真を残して受領書に記載します。`,
    "開梱は途切れない動画で撮影し、運送補償や工場サポートの証拠として保管してください。",
    "購入リストと寸法・色・金物・付属品を照合します。",
    "220V照明・電気製品は施工者が帰る前に通電テストを行ってください。",
    "破損があれば48時間以内に写真・動画とともに国内運送会社および工場へ連絡します。",
    "予備部品を保管し、梱包材はマンション指定場所へ処分。設置後は7〜14日換気すると安心です。",
  ],
};

export default async function ExportView({ d, langParam, mode, shareToken: token }: { d: Design; langParam?: string; mode: "owner" | "share"; shareToken?: string }) {
  const owner = mode === "owner";
  const lang: Lang = LANGS.includes(langParam as Lang)
    ? (langParam as Lang)
    : await resolveServerLang(langParam, d.lang ?? "zh-Hans");
  const cn = isCn(d.market);
  const t = (k: keyof typeof L) => (cn && L_CN[k] ? L_CN[k]![lang] : L[k][lang]);
  const fp = designFloorplan(d);
  const m = findMarket(d.market)!;
  const { budget: b, compliance } = report(d);
  const money = (cny: number) => (cn ? `¥${Math.round(cny * m.perCny).toLocaleString("en")}` : `${m.currency} ${Math.round(cny * m.perCny).toLocaleString("en")}`);
  const local = (v: number) => (cn ? `¥${Math.round(v).toLocaleString("en")}` : `${m.currency} ${Math.round(v).toLocaleString("en")}`);
  const domesticHow = (row: ReturnType<typeof explainBudget>[number]) => row.how;
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000"}`;
  // 纯只读查询已签发的回价链接与分享链接，绝不在渲染 /d/[id] 时隐式写入 rfq_tokens 或 share_tokens
  const issuedMap = owner ? issuedRfqsForDesign(d.id) : new Map<string, { token: string }>();
  const existingShareTok = owner ? findShareToken(d.id) : null;
  const shareUrl = owner && existingShareTok ? `${origin}/s/${existingShareTok}` : undefined;
  const rfqs = owner
    ? buildRfqs(d, {
        replyUrl: (no) => {
          const hit = issuedMap.get(no);
          return hit ? `${origin}/q/${hit.token}` : "";
        },
      })
    : [];
  const tl = buildTimeline(b, d.moveIn);
  const rawWhy = explainRange(b, m, lang);
  const why = cn
    ? {
        range:
          lang === "zh-Hans"
            ? `${local(b.lowLocal)}–${Math.round(b.highLocal).toLocaleString("en")}：出厂价 −5%/+10%，国内专线物流与入户搬运 −15%/+20%。`
            : rawWhy.range,
        retail: rawWhy.retail,
      }
    : rawWhy;
  const qc = qcChecklist(d);
  const reviews = rfqs.flatMap((r) => {
    const q = d.quotes?.find((x) => x.rfqNo === r.no);
    return q ? [{ q, rv: reviewQuote(q, r, d.market) }] : [];
  });
  const article = shareArticle(d, lang === "zh-Hans" || lang === "zh-Hant" ? "zh-Hans" : "en");
  const units = unitsOf(d);
  const usedCatalog = [...new Set(d.placements.map((p) => p.itemId))].map((id) => findItem(id)).filter((it): it is NonNullable<typeof it> => !!it);
  const home = d.homeId ? await loadHome(d.homeId) : null;
  const homeName = home?.name ?? d.project ?? fp.name.en;
  // Always resolve MEP origins (zero-config auto-inference when utilityPoints is empty) so Sheet 05 PDF & DXF always carry color-coded routing out of the box
  const resolvedMepOrigins = resolveMepOrigins(fp, d.utilityPoints, d.levels);
  const hasMepOrigins = Boolean(
    resolvedMepOrigins.panel || resolvedMepOrigins.supply || resolvedMepOrigins.stacks.length || d.electric || d.utilityPoints?.length,
  );
  const mepElec = hasMepOrigins
    ? electricalPlan({
        fp,
        placements: d.placements,
        utilityPoints: d.utilityPoints,
        settings: d.electric,
        market: d.market,
        homeName,
        lookup: findItem,
        levels: d.levels,
        petHome: d.petHome,
      })
    : undefined;
  const mepPlumb = hasMepOrigins
    ? plumbingPlan({
        fp,
        utilityPoints: d.utilityPoints,
        settings: d.electric,
        market: d.market,
        homeName,
        levels: d.levels,
      })
    : undefined;
  const mepHeat = d.electric?.heating?.enabled
    ? heatingPlan({
        fp,
        market: d.market,
        settings: d.electric.heating,
        utilityPoints: d.utilityPoints,
        shelterRoomId: d.electric.shelterRoomId,
        placements: d.placements,
        cabinets: d.cabinets,
        lookup: findItem,
      })
    : null; // Stage 7
  const mepHvac = hasMepOrigins
    ? computeHvacPlan({
        fp,
        market: d.market,
        settings: d.electric,
        placements: d.placements,
        cabinets: d.cabinets,
        ceilingWall: d.ceilingWall,
        household: d.household,
        lookup: findItem,
      })
    : null;
  const mepHandover = mepElec
    ? buildMepHandoverSheet({
        fp,
        electrical: mepElec,
        plumbing: mepPlumb,
        lang,
      })
    : null;
  const mepBom =
    mepElec || mepPlumb
      ? buildMepBom({
          electrical: mepElec,
          plumbing: mepPlumb,
          heating: mepHeat ?? undefined,
          hvac: mepHvac ?? undefined,
          market: d.market,
          units,
        })
      : null;
  const wholeHome = computeThemeCostBreakdown(d, d.market, undefined, fp, homeName);
  const tiling = d.tiling
    ? tilingPlan({
        fp,
        settings: d.tiling,
        placements: d.placements,
        lookup: findItem,
        elecPlan: mepElec,
        plumbPlan: mepPlumb,
        ceilingH: d.electric?.ceilingH,
      })
    : undefined;
  // 这份导出里出现过的术语，文末统一用白话解释（大陆模式不展示海运/拼箱/GST等跨境术语）
  const terms = cn
    ? termsIn(...compliance.map((c) => c.message[lang]))
    : termsIn(...explainBudget(b, m, lang).map((r) => r.how), why.range, ...compliance.map((c) => c.message[lang]), ...rfqs.map((r) => r.text), t("lcl"), t("fclOwn"));

  const isMultiLevel = Boolean(d.levels?.enabled && d.levels.levels.length > 1 && b.levelBreakdown?.length);
  const multiSheetSummary = isMultiLevel
    ? buildSheetPackSummary({
        fp,
        projectName: fp.name.en,
        market: d.market,
        lang,
        units,
        placements: d.placements,
        tiling: d.tiling,
        cabinets: d.cabinets,
        ceilingWall: d.ceilingWall,
        renovation: d.renovation,
        levels: d.levels,
        themeMeta: d.themeMeta,
        electrical: mepElec,
        plumbing: mepPlumb,
        heating: mepHeat,
        ceilingH: d.electric?.ceilingH,
        northDeg: d.north,
      })
    : null;
  const floorPackingMarks = isMultiLevel ? collectFloorPackingMarks(d) : [];

  // 按楼层与房间分组、同款合并数量（多层别墅覆盖全部楼层）
  const rooms = isMultiLevel && d.levels
    ? [...d.levels.levels]
        .sort((a, bLvl) => a.levelIndex - bLvl.levelIndex)
        .flatMap((lvl) => {
          const lvlFp = resolveLevelFloorplan(fp, d.levels, lvl.levelIndex);
          const fCode = lvl.levelIndex < 0 ? `B${Math.abs(lvl.levelIndex)}` : `${lvl.levelIndex + 1}F`;
          return lvlFp.rooms
            .map((r) => {
              const counts = new Map<string, number>();
              for (const p of d.placements.filter((p) => (p.levelIndex ?? 0) === lvl.levelIndex && p.roomId === r.id)) {
                counts.set(p.itemId, (counts.get(p.itemId) ?? 0) + 1);
              }
              return {
                key: `${fCode}-${r.id}`,
                floorCode: fCode,
                room: r,
                lines: [...counts].map(([id, n]) => ({ it: findItem(id)!, n })).filter((l) => l.it),
              };
            })
            .filter((g) => g.lines.length);
        })
    : fp.rooms
        .map((r) => {
          const counts = new Map<string, number>();
          for (const p of d.placements.filter((p) => p.roomId === r.id)) counts.set(p.itemId, (counts.get(p.itemId) ?? 0) + 1);
          return { key: r.id, floorCode: undefined as string | undefined, room: r, lines: [...counts].map(([id, n]) => ({ it: findItem(id)!, n })).filter((l) => l.it) };
        })
        .filter((g) => g.lines.length);

  // 每个房间取最新的一张图（高清优先）
  const shots = new Map<string, { id: string; roomId: string }>();
  for (const j of listJobs(d.id).filter((j) => j.status === "done" && j.quality !== "panorama").sort((a, b) => (a.quality === b.quality ? b.createdAt - a.createdAt : a.quality === "final" ? -1 : 1)))
    if (!shots.has(j.roomId)) shots.set(j.roomId, j);
  const roomName = (id: string) => fp.rooms.find((r) => r.id === id)?.name[lang] ?? id;

  const tilingSection = tiling ? (
    <section className="ex-tiling" data-testid="export-tiling-bom">
      <h2>{t("tilingTitle")}</h2>
      <div className="ex-tiling-meta">
        <span>
          {t("tilingTotalBuy")}: <b>{fmtArea(tiling.bom.totalBuyAreaM2, units)}</b> ·{" "}
          <b>
            {tiling.bom.totalBuyTiles} {t("tilingPcs")} / {tiling.bom.totalBoxes} {t("tilingBoxes")}
          </b>
          {tiling.bom.totalOffcutSaved > 0 ? ` (${t("tilingReused")} −${tiling.bom.totalOffcutSaved})` : ""}
        </span>
        <span>
          {t("tilingGrout")}:{" "}
          <b>
            {tiling.bom.totalGroutTubes} {t("tilingTubes")}
          </b>{" "}
          ({fmtRoomLen(tiling.bom.totalGroutLengthM, units)})
        </span>
        {tiling.bom.totalAdhesiveBags > 0 && (
          <span>
            {t("tilingAdhesive")}:{" "}
            <b>
              {tiling.bom.totalAdhesiveBags} {t("tilingBags")}
            </b>
          </span>
        )}
        <span>
          {t("tilingSkirting")}: <b>{fmtRoomLen(tiling.bom.skirtingLengthM, units)}</b> ({tiling.bom.skirtingPieces} {t("tilingPcs")})
        </span>
        <span>
          {t("tilingThresholds")}: <b>{tiling.bom.thresholdCount}</b> · {t("tilingStrips")}: <b>{tiling.bom.stripCount}</b>
        </span>
        {tiling.bom.drillHoleCount > 0 && (
          <span>
            {t("tilingDrills")}: <b>{tiling.bom.drillHoleCount}</b>
          </span>
        )}
      </div>
      <table className="ex-table">
        <thead>
          <tr>
            <th>{t("tilingRoom")}</th>
            <th>{t("tilingSpec")}</th>
            <th className="num">{t("tilingNet")}</th>
            <th className="num">{t("tilingBuyBoxes")}</th>
            <th className="num">{t("tilingGrout")}</th>
          </tr>
        </thead>
        <tbody>
          {tiling.bom.lines.map((line) => {
            const roomSkirt =
              line.role === "floor"
                ? tiling.rooms
                    .filter((r) => line.roomIds.includes(r.roomId) && r.skirtingLengthM > 0)
                    .map((r) => `${roomName(r.roomId)} ${fmtRoomLen(r.skirtingLengthM, units)}`)
                : [];
            return (
              <tr key={line.specCode}>
                <td>
                  <div>
                    <span className="chip">{t(line.role === "floor" ? "tilingFloor" : "tilingWall")}</span>{" "}
                    {line.roomIds.map(roomName).join(" · ")}
                  </div>
                  {roomSkirt.length > 0 && (
                    <div className="muted tiny">
                      {t("tilingSkirting")}: {roomSkirt.join(" · ")}
                    </div>
                  )}
                </td>
                <td>
                  <div>
                    <b>{line.specCode}</b> · {line.label[lang]}
                  </div>
                  <div className="muted tiny">{fmtTileSize(line.tileW, line.tileH, units)}</div>
                </td>
                <td className="num">{fmtArea(line.netAreaM2, units)}</td>
                <td className="num">
                  <b>{line.buyCount}</b> <span className="muted tiny">(+{line.wastagePct}%)</span> / {line.boxes}
                </td>
                <td className="num">
                  {line.groutTubes > 0 ? `${line.groutTubes} ${t("tilingTubes")}` : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  ) : null;

  const routingLabel = (mode?: string) =>
    mode === "all_top"
      ? ({ en: "All-Overhead", "zh-Hans": "水电全走顶", "zh-Hant": "水電全走頂", ja: "天井一括配線" }[lang])
      : mode === "point_to_point"
        ? ({ en: "Point-to-Point", "zh-Hans": "大弯点对点", "zh-Hant": "大彎點對點", ja: "最短直線配線" }[lang])
        : ({ en: "Water-Top / Elec-Floor", "zh-Hans": "水走顶电走地", "zh-Hant": "水走頂電走地", ja: "水天井・電床" }[lang]);
  const installLabel = (method?: string) =>
    method === "trunking"
      ? ({ en: "Surface PVC Trunking", "zh-Hans": "明装 PVC 线槽", "zh-Hant": "明裝 PVC 線槽", ja: "露出 PVC モール" }[lang])
      : method === "ceilingVoid"
        ? ({ en: "Ceiling Void Cavity", "zh-Hans": "吊顶空腔敷设", "zh-Hant": "假天花空腔敷設", ja: "天井懐配線" }[lang])
        : ({ en: "Concealed Chasing", "zh-Hans": "墙面暗埋开槽", "zh-Hant": "牆面暗埋開坑", ja: "壁内埋設" }[lang]);
  const acLabel = (ac?: string) =>
    ac === "ducted"
      ? ({ en: "Ducted Central AC", "zh-Hans": "中央风管机", "zh-Hant": "中央風管機", ja: "ダクト式中央空調" }[lang])
      : ac === "multi"
        ? ({ en: "Multi-Split VRF", "zh-Hans": "一拖多多联机", "zh-Hant": "一拖多多聯機", ja: "マルチエアコン" }[lang])
        : ({ en: "Wall Split AC", "zh-Hans": "分体挂机空调", "zh-Hant": "分體冷氣機", ja: "壁掛けセパレート" }[lang]);
  const smartLabel = (lv?: string) =>
    lv === "wired"
      ? ({ en: "Wired KNX/DALI", "zh-Hans": "有线智能 KNX", "zh-Hant": "有線智能 KNX", ja: "有線 KNX/DALI" }[lang])
      : lv === "wireless"
        ? ({ en: "Wireless Smart + PoE AP", "zh-Hans": "无线智能 + 吸顶 AP", "zh-Hant": "無線智能 + 吸頂 AP", ja: "無線スマート＋AP" }[lang])
        : lv === "none"
          ? ({ en: "Standard Basic", "zh-Hans": "基础常规", "zh-Hant": "基礎常規", ja: "標準基本" }[lang])
          : ({ en: "Smart-Ready (Neutral Wire)", "zh-Hans": "零线智能预留", "zh-Hant": "零線智能預留", ja: "中性線スマート準備" }[lang]);
  const heaterLabel = (wh?: string) =>
    wh === "gas"
      ? ({ en: "Gas Water Heater (GB 55009)", "zh-Hans": "燃气热水器 (GB 55009 强排)", "zh-Hant": "燃氣熱水爐 (GB 55009)", ja: "ガス給湯器（強制排気）" }[lang])
      : wh === "instant"
        ? ({ en: "Instant Electric Heater", "zh-Hans": "即热式热水器", "zh-Hant": "即熱式熱水爐", ja: "瞬間式給湯器" }[lang])
        : wh === "none"
          ? ({ en: "None / Central Hot Water", "zh-Hans": "无独立热水器", "zh-Hant": "無獨立熱水爐", ja: "給湯器なし" }[lang])
          : ({ en: "Storage Tank Heater", "zh-Hans": "储水式热水器", "zh-Hant": "儲水式熱水爐", ja: "貯湯式給湯器" }[lang]);
  const tradeLabel = (trKind: "electrical" | "plumbing" | "heating") =>
    trKind === "electrical" ? t("mepTradeElec") : trKind === "plumbing" ? t("mepTradePlumb") : t("mepTradeHeat");

  const totalRiserCount = (mepElec?.risers?.length ?? 0) + (mepPlumb?.risers?.length ?? 0);
  const mepSection =
    mepElec && mepBom ? (
      <section id="ex-mep" className="ex-tiling ex-mep" data-testid="export-mep-section">
        <h2>{t("mepTitle")}</h2>
        <div className="ex-tiling-meta" data-testid="export-mep-meta">
          <span>
            {t("mepStandard")}: <b>[{mepElec.standard.region}] {mepElec.standard.code}</b>
          </span>
          <span>
            {t("mepRouting")}: <b>{routingLabel(mepElec.settings.routingMode)}</b>
          </span>
          <span>
            {t("mepInstall")}: <b>{installLabel(mepElec.settings.install)}</b>
          </span>
          <span>
            {t("mepAc")}: <b>{acLabel(mepElec.settings.acType)}</b>
          </span>
          <span>
            {t("mepSmart")}: <b>{smartLabel(mepElec.settings.smartLevel)}</b>
          </span>
          {mepElec.wifi && (
            <span data-testid="export-mep-wifi-meta">
              {lang === "en" ? "Wi-Fi Networking" : lang === "ja" ? "全館Wi-Fi" : "全屋组网"}:{" "}
              <b>
                {WIFI_TOPOLOGY_META[mepElec.wifi.topology].title[lang]} · 5GHz {mepElec.wifi.overallCoveragePct}% ({mepElec.wifi.nodes.length}{lang === "en" ? " nodes" : "台"})
              </b>
            </span>
          )}
          <span>
            {t("mepEstTotal")}:{" "}
            <b>
              {local(mepBom.totalLow)}–{Math.round(mepBom.totalHigh).toLocaleString("en")}
            </b>{" "}
            <span className="muted tiny">({local(wholeHome.mepLocal)})</span>
          </span>
        </div>

        {/* Whole-Home 5GHz Networking & Weak-Current Box Handover Summary */}
        {mepElec.wifi && (
          <div className="ex-wifi-handover" data-testid="export-mep-wifi-handover">
            <div className="ex-wifi-head">
              <strong>
                📶 {lang === "en" ? "Whole-Home 5GHz Networking & Weak-Current Box Handover" : lang === "ja" ? "全館 5GHz Wi-Fi 配線・弱電ボックス仕様" : "全屋 5GHz 组网与弱电箱预留交底"}
              </strong>
              <span className="chip">
                {WIFI_TOPOLOGY_META[mepElec.wifi.topology].title[lang]} · {mepElec.wifi.overallCoveragePct}%
              </span>
            </div>
            <p className="muted small" style={{ margin: "4px 0 8px" }}>
              {mepElec.wifi.weakBoxSpec.summary[lang]} · {mepElec.wifi.weakBoxSpec.tvWallTip[lang]}
            </p>
            <div className="ex-wifi-nodes">
              {mepElec.wifi.nodes.map((n) => (
                <span key={n.id} className="ex-wifi-node-chip" title={n.wiringLabel[lang]}>
                  <b>{n.shortLabel[lang]}</b> · {n.mountLabel[lang]} ({n.backhaul === "fiber" ? "FTTR" : "Cat6A"})
                </span>
              ))}
            </div>
          </div>
        )}

        {/* DB Circuit Schedule */}
        <h3 style={{ margin: "14px 0 8px", fontSize: 15 }}>{t("mepCircuitTitle")}</h3>
        <table className="ex-table" data-testid="export-mep-circuits">
          <thead>
            <tr>
              <th>{t("mepColCircuit")}</th>
              <th>{t("mepColPurpose")}</th>
              <th>{t("mepColBreaker")}</th>
              <th>{t("mepColCable")}</th>
              <th>{t("mepColRcd")}</th>
              <th className="num">{t("mepColConduit")}</th>
              <th className="num">{t("mepColLoad")}</th>
              <th className="num">{t("mepColDrop")}</th>
            </tr>
          </thead>
          <tbody>
            {mepElec.circuits.map((c) => (
              <tr key={c.id}>
                <td>
                  <b>{c.id}</b>
                </td>
                <td>
                  <div>
                    {CLASS_LABEL[c.cls][lang]}
                    {c.topology === "ring_final" ? (
                      <>
                        {" "}
                        <span className="chip">RING</span>
                      </>
                    ) : null}
                  </div>
                  {c.rooms.length > 0 && (
                    <div className="muted tiny">{c.rooms.map(roomName).join(" · ")}</div>
                  )}
                </td>
                <td>{c.breakerA}A MCB</td>
                <td>{c.cableMm2} mm²</td>
                <td>{c.rcd ? "30mA ✓" : "—"}</td>
                <td className="num">{fmtRoomLen(c.conduitM, units)}</td>
                <td className="num">{c.loadW} W</td>
                <td className="num">{c.dropPct.toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Priced MEP BOM Table */}
        <h3 style={{ margin: "16px 0 8px", fontSize: 15 }}>{t("mepBomTitle")}</h3>
        <table className="ex-table" data-testid="export-mep-bom">
          <thead>
            <tr>
              <th>{t("mepColTrade")}</th>
              <th>{t("mepColCode")}</th>
              <th>{t("mepColItem")}</th>
              <th className="num">{t("mepColQty")}</th>
              <th className="num">{t("mepColUnitRange")}</th>
              <th className="num">{t("mepColSubRange")}</th>
            </tr>
          </thead>
          <tbody>
            {mepBom.lines.map((line) => (
              <tr key={line.id}>
                <td>
                  <span className="chip">{tradeLabel(line.trade)}</span>
                </td>
                <td>
                  <b>{line.code}</b>
                </td>
                <td>
                  <div>{line.label[lang]}</div>
                  <div className="muted tiny">{line.explain[lang]}</div>
                </td>
                <td className="num">{line.displayQty}</td>
                <td className="num">
                  {local(line.unitLow)}–{Math.round(line.unitHigh).toLocaleString("en")}
                </td>
                <td className="num">
                  <b>
                    {local(line.totalLow)}–{Math.round(line.totalHigh).toLocaleString("en")}
                  </b>
                </td>
              </tr>
            ))}
            <tr className="ex-room">
              <td colSpan={5}>
                <b>{t("mepEstTotal")}</b> ({mepElec.standard.region} · {mepElec.voltage}V · {mepElec.totals.circuits} {t("mepColCircuit")})
              </td>
              <td className="num">
                <b>
                  {local(mepBom.totalLow)}–{Math.round(mepBom.totalHigh).toLocaleString("en")}
                </b>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Plumbing & Underfloor Heating Summary */}
        <h3 style={{ margin: "16px 0 8px", fontSize: 15 }}>{t("mepPlumbHeatTitle")}</h3>
        <div className="ex-tiling-meta" data-testid="export-mep-plumbing-heating">
          {mepPlumb && (
            <>
              <span>
                {t("mepColdPipe")}: <b>{fmtRoomLen(mepPlumb.totals.coldPipeM, units)}</b>{" "}
                <span className="muted tiny">({mepPlumb.standard.plumbingPipeSpec.cold})</span>
              </span>
              <span>
                {t("mepHotPipe")}: <b>{fmtRoomLen(mepPlumb.totals.hotPipeM, units)}</b>{" "}
                <span className="muted tiny">({mepPlumb.standard.plumbingPipeSpec.hot})</span>
              </span>
              <span>
                {t("mepDrainPipe")}:{" "}
                <b>
                  {fmtRoomLen(mepPlumb.totals.drain50M, units)} / {fmtRoomLen(mepPlumb.totals.drain110M, units)}
                </b>
              </span>
              <span>
                {t("mepRisers")}: <b>{totalRiserCount}</b>
              </span>
            </>
          )}
          <span>
            {t("mepWaterHeater")}: <b>{heaterLabel(mepElec.settings.waterHeater)}</b>
          </span>
          <span>
            {t("mepUfhZones")}:{" "}
            <b>
              {mepHeat?.enabled
                ? `${mepHeat.totals.loopCount} zones · ${mepHeat.totals.manifoldPorts}-port · ${fmtRoomLen(mepHeat.totals.pipeLengthM, units)} (${fmtArea(mepHeat.totals.heatedAreaM2, units)}, ${(mepHeat.totals.totalHeatLoadW / 1000).toFixed(2)} kW)`
                : t("mepUfhOff")}
            </b>
          </span>
          {mepHvac?.erv.enabled && (
            <span>
              {lang === "en" ? "Whole-Home ERV" : "全屋新风 ERV"}:{" "}
              <b>{mepHvac.erv.airflowM3h} m³/h · {mepHvac.erv.totals.totalDuctM} m · {mepHvac.erv.totals.beamAdapters} {lang === "en" ? "beam nodes" : "处过梁节点"}</b>
            </span>
          )}
        </div>

        {/* Item #160: Room-by-Room MEP Height Handover Sheet (Worker Wall-Printable Schedule) */}
        {mepHandover && mepHandover.rows.length > 0 && (
          <div style={{ marginTop: 18 }} data-testid="export-mep-handover-sheet">
            <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>
              {lang === "en"
                ? `Room-by-Room MEP Height Handover Sheet (${mepHandover.summary.totalPoints} points)`
                : `分房间水电点位高度交底表（工人贴墙弹线版 · 共 ${mepHandover.summary.totalPoints} 点）`}
            </h3>
            <table className="ex-table">
              <thead>
                <tr>
                  <th>{lang === "en" ? "Code" : "编号"}</th>
                  <th>{lang === "en" ? "Room" : "房间"}</th>
                  <th>{lang === "en" ? "Point & Spec" : "功能名称与规格"}</th>
                  <th>{lang === "en" ? "Circuit / System" : "回路/系统"}</th>
                  <th className="num">{lang === "en" ? "Height" : "离地高度"}</th>
                  <th>{lang === "en" ? "Wall / Offset" : "墙面/距角"}</th>
                  <th>{lang === "en" ? "Control & Site Notes" : "双控与施工注意"}</th>
                </tr>
              </thead>
              <tbody>
                {mepHandover.rows.map((r) => (
                  <tr key={r.code}>
                    <td className="mono"><b>{r.code}</b></td>
                    <td>{r.roomName[lang]}</td>
                    <td><b>{r.label}</b><div className="muted tiny">{r.spec}</div></td>
                    <td className="tiny">{r.circuitOrSystem}</td>
                    <td className="num mono"><b>{r.heightMm} mm</b></td>
                    <td className="tiny mono">{r.wallLabel} · {r.offsetCm} cm</td>
                    <td className="tiny">
                      {r.controlLink !== "—" ? `[${r.controlLink}] ` : ""}
                      {r.constructionNote}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    ) : null;

  const wholeHomeMepStrip = mepBom ? (
    <div className="ex-tiling-meta" style={{ marginTop: 10, paddingTop: 8, borderTop: "1px dashed var(--line)" }} data-testid="export-budget-mep-summary">
      <span>
        {t("mepWholeHomeStrip")}: <b>{local(wholeHome.totalLocal)}</b>
      </span>
      <span>
        {t("mepBucketLabel")}: <b>{local(wholeHome.mepLocal)}</b>{" "}
        <span className="muted tiny">
          ({local(mepBom.totalLow)}–{Math.round(mepBom.totalHigh).toLocaleString("en")})
        </span>
      </span>
    </div>
  ) : null;

  const villaSection =
    isMultiLevel && b.levelBreakdown?.length ? (
      <section className="villa-export-card" data-testid="villa-export-summary">
        <div className="villa-export-head">
          <div>
            <h2>{t("villaTitle")}</h2>
            <p className="villa-export-sub">
              {multiSheetSummary ? `${multiSheetSummary.sheetCount}P · ${t("villaPackBadge")}` : t("villaPackBadge")}
            </p>
          </div>
          {multiSheetSummary && (
            <span className="villa-export-sheet-badge" data-testid="villa-export-sheet-badge">
              PDF {multiSheetSummary.sheetCount} Sheets · DXF A-STAIR / A-VOID
            </span>
          )}
        </div>

        {b.containerRecommendation && (
          <div className="villa-export-container" data-testid="villa-export-container">
            <div className="villa-export-container-headline">
              <span className="villa-export-mode-pill">
                {b.containerRecommendation.recommendedLabel}
              </span>
              <strong>{b.containerRecommendation.summary[lang]}</strong>
            </div>
            <div className="villa-export-modes">
              <div className={`villa-export-mode-box${b.containerRecommendation.recommendedMode === "LCL" ? " is-best" : ""}`}>
                <div className="villa-export-mode-top">
                  <span>{t("villaLclLabel")}</span>
                  {b.containerRecommendation.recommendedMode === "LCL" && (
                    <span className="villa-export-best-tag">{t("villaBestBadge")}</span>
                  )}
                </div>
                <b>{local(b.containerRecommendation.options.lcl.shippingLocal)}</b>
                <span className="muted tiny">{fmtVolume(b.containerRecommendation.totalCbm, units)}</span>
              </div>
              <div className={`villa-export-mode-box${b.containerRecommendation.recommendedMode === "20GP" ? " is-best" : ""}`}>
                <div className="villa-export-mode-top">
                  <span>{t("villa20Label")}</span>
                  {b.containerRecommendation.recommendedMode === "20GP" && (
                    <span className="villa-export-best-tag">{t("villaBestBadge")}</span>
                  )}
                </div>
                <b>{local(b.containerRecommendation.options.gp20.shippingLocal)}</b>
                <span className="muted tiny">
                  {b.containerRecommendation.options.gp20.count}×{cn ? "4.2m 货车" : "20GP"} · {b.containerRecommendation.options.gp20.fillPct}%
                </span>
              </div>
              <div
                className={`villa-export-mode-box${
                  b.containerRecommendation.recommendedMode === "40HQ" || b.containerRecommendation.recommendedMode === "MULTI_FCL"
                    ? " is-best"
                    : ""
                }`}
              >
                <div className="villa-export-mode-top">
                  <span>{t("villa40Label")}</span>
                  {(b.containerRecommendation.recommendedMode === "40HQ" || b.containerRecommendation.recommendedMode === "MULTI_FCL") && (
                    <span className="villa-export-best-tag">{t("villaBestBadge")}</span>
                  )}
                </div>
                <b>{local(b.containerRecommendation.options.hq40.shippingLocal)}</b>
                <span className="muted tiny">
                  {b.containerRecommendation.options.hq40.count}×{cn ? "6.8m 货车" : "40HQ"} · {b.containerRecommendation.options.hq40.fillPct}%
                </span>
              </div>
            </div>
          </div>
        )}

        <table className="ex-table villa-export-table">
          <thead>
            <tr>
              <th>{t("villaColFloor")}</th>
              <th className="num">{t("villaColArea")}</th>
              <th className="num">{t("villaColFurn")}</th>
              <th className="num">{t("villaColCab")}</th>
              <th className="num">{t("villaColStair")}</th>
              <th className="num">{t("villaColCbm")}</th>
              <th className="num">{t("villaColSub")}</th>
            </tr>
          </thead>
          <tbody>
            {b.levelBreakdown.map((lvl) => (
              <tr key={lvl.code}>
                <td>
                  <span className="villa-export-floor-tag">{lvl.code}</span>{" "}
                  <span>{lvl.label[lang]}</span>
                </td>
                <td className="num">{fmtArea(lvl.areaM2, units)}</td>
                <td className="num">{lvl.itemCount}</td>
                <td className="num">{lvl.cabinetCount}</td>
                <td className="num">{lvl.stairLocal > 0 ? local(lvl.stairLocal) : "—"}</td>
                <td className="num">{lvl.cbm.toFixed(2)} m³</td>
                <td className="num">
                  <b>{local(lvl.subtotalLocal)}</b>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="villa-export-total-row">
              <td>
                <b>{t("villaTotalRow")}</b> ({b.levelBreakdown.length}F)
              </td>
              <td className="num">
                <b>{fmtArea(b.levelBreakdown.reduce((s, l) => s + l.areaM2, 0), units)}</b>
              </td>
              <td className="num">
                <b>{b.levelBreakdown.reduce((s, l) => s + l.itemCount, 0)}</b>
              </td>
              <td className="num">
                <b>{b.levelBreakdown.reduce((s, l) => s + l.cabinetCount, 0)}</b>
              </td>
              <td className="num">
                <b>{b.stairLocal ? local(b.stairLocal) : "—"}</b>
              </td>
              <td className="num">
                <b>{b.levelBreakdown.reduce((s, l) => s + l.cbm, 0).toFixed(2)} m³</b>
              </td>
              <td className="num">
                <b>{local(b.levelBreakdown.reduce((s, l) => s + l.subtotalLocal, 0))}</b>
              </td>
            </tr>
          </tfoot>
        </table>

        {floorPackingMarks.length > 0 && (
          <div className="villa-export-marks" data-testid="villa-export-packing-marks">
            <div className="villa-export-marks-title">{t("villaMarksTitle")}</div>
            <div className="villa-export-marks-list">
              {floorPackingMarks.slice(0, 10).map((mk) => (
                <span key={mk.packingMark} className={`villa-export-mark-chip ${mk.kind}`}>
                  <code>{mk.packingMark}</code>
                  <span>{mk.label}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>
    ) : null;

  const cabinetCount = d.cabinets?.items?.length ?? 0;
  const hasHardDecorOrCustom = Boolean(
    cabinetCount > 0 ||
      d.tiling ||
      d.ceilingWall ||
      (d.openings?.items?.length ?? 0) > 0 ||
      d.levels?.enabled,
  );
  const pageTitle = d.placements.length === 0 && hasHardDecorOrCustom ? t("titleDesign") : t("title");

  const { verified: verifiedAnchors, boundaries: boundaryAnchors } = anchorsForMarket(d.market);
  // Share-mode safe design payload for client ZhihuSharePostModal (zero designId/quotes leak on /s/<token>)
  const zhihuShareDesign: Design = owner
    ? d
    : {
        ...d,
        id: "shared",
        homeId: "",
        messages: [],
        quotes: undefined,
        notes: [],
      };

  return (
    <main className="export">
      <header className="ex-head">
        <div className="ex-brand">
          <Kanshan mood="wave" size={72} className="ex-kanshan" alt={t("by")} />
          <div>
            <div className="muted small" style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <KanshanLogo size={18} variant="badge" />
              <span>{t("brandFull")} · {t("by")}</span>
            </div>
            <h1>{pageTitle}</h1>
            <div className="muted">
              {fp.name[lang]} · {t("shipTo")} {m.name[lang]} · {new Date(d.createdAt).toISOString().slice(0, 10)}{owner ? ` · #${d.id}` : ""}
            </div>
          </div>
        </div>
        <div className="ex-actions no-print">
          <PrintButton label={t("print")} requireLogin={true} shareMode={!owner} lang={lang} />
          <ExportPlanButtons
            fp={isMultiLevel && d.levels ? ({ ...fp, levels: d.levels } as typeof fp) : fp}
            lang={lang}
            units={units}
            requireLogin={true}
            shareMode={!owner}
            menuLabel={t("cadMenu")}
            dxfLabel={t("exportDxf")}
            pdfLabel={t("exportMarkedPdf")}
            packPdfLabel={
              multiSheetSummary
                ? lang === "zh-Hans"
                  ? `多层施工图 (${multiSheetSummary.sheetCount} 页 PDF)`
                  : lang === "zh-Hant"
                    ? `多層施工圖 (${multiSheetSummary.sheetCount} 頁 PDF)`
                    : lang === "ja"
                      ? `多層施工図 (${multiSheetSummary.sheetCount}頁 PDF)`
                      : `Multi-Floor Pack (${multiSheetSummary.sheetCount}p PDF)`
                : t("exportPackPdf")
            }
            packDxfLabel={
              multiSheetSummary
                ? lang === "zh-Hans"
                  ? "多层施工图 (DXF · 含楼梯/挑空)"
                  : lang === "zh-Hant"
                    ? "多層施工圖 (DXF · 含樓梯/挑空)"
                    : lang === "ja"
                      ? "多層施工図 (DXF・階段/吹抜)"
                      : "Multi-Floor Pack (DXF)"
                : t("exportPackDxf")
            }
            title={fp.name[lang]}
            filenameBase={owner ? `kanshan-${d.id}` : `kanshan-${fp.id}`}
            placements={d.placements}
            catalogItems={usedCatalog}
            electrical={mepElec}
            plumbing={mepPlumb}
            heating={mepHeat}
            tiling={d.tiling}
            cabinets={d.cabinets}
            ceilingWall={d.ceilingWall}
            openings={d.openings}
            surfaceFinishes={d.surfaceFinishes}
            finishes={d.finishes}
            renovation={d.renovation}
            themeMeta={d.themeMeta}
            market={d.market}
            ceilingH={d.electric?.ceilingH}
            northDeg={d.north}
          />
          {owner && (
            <ShareButton
              url={shareUrl}
              designId={d.id}
              initialSharePath={existingShareTok ? `/s/${existingShareTok}` : null}
              label={t("share")}
              done={t("copied")}
              revokeLabel={t("revokeShare")}
              revokedLabel={t("revokedShare")}
            />
          )}
          {owner && (
            <a className="btn-pill ghost small" href={d.homeId ? `/h/${d.homeId}?plan=${d.id}` : `/?d=${d.id}`}>
              {t("studio")}
            </a>
          )}
          <AccountMenu compact loginMode="modal" showSyncHint={owner} lang={lang} privateRoute={owner} />
          <LangLinkDropdown lang={lang} />
        </div>
      </header>

      {/* Item #195 Entry B: Zero-login-wall Zhihu Anti-Pitfall Review Post & Share Poster Card */}
      <ZhihuSharePostEntryCard
        design={zhihuShareDesign}
        floorplan={fp}
        lang={lang}
        homeName={fp.name[lang]}
        budget={b}
        compliance={compliance}
        electrical={mepElec}
        heating={mepHeat}
        testId="export-zhihu-share-card"
      />

      {/* Stage 7 + Item #170: Multi-Room 720° Hotspot Panorama Tour with 1-click immersive mode (strictly share-token safe — zero designId) */}
      <ShareTourSection
        fp={fp}
        placements={d.placements}
        catalog={usedCatalog}
        finishes={d.finishes}
        surfaceFinishes={d.surfaceFinishes}
        tiling={d.tiling}
        cabinets={d.cabinets}
        themeMeta={d.themeMeta}
        lang={lang}
        units={units}
        northDeg={d.north}
        isShareMode={!owner}
      />

      {/* Item #170: Interactive Per-Room 4-Way Wall Elevations (A/B/C/D) Blueprint Viewer */}
      <section className="ex-elevations no-print" data-testid="export-room-elevations">
        <RoomElevationPanel
          fp={fp}
          placements={d.placements}
          catalog={usedCatalog}
          finishes={d.finishes}
          surfaceFinishes={d.surfaceFinishes}
          ceilingWall={d.ceilingWall}
          cabinets={d.cabinets}
          openings={d.openings}
          electricSettings={d.electric}
          utilityPoints={d.utilityPoints}
          elecPlan={mepElec}
          plumbPlan={mepPlumb}
          market={d.market}
          ceilingH={d.ceilingWall?.ceilingHeightM ?? d.electric?.ceilingH}
          lang={lang}
          units={units}
          compact
          requireLogin={true}
        />
      </section>

      {/* S3 Bilateral Sync: Live Foshan Factory Fulfillment (owner /d/[id] only — never expose designId on /s/[token]) */}
      {owner && <FactoryFulfillmentCard designId={d.id} lang={lang} variant="export" market={d.market} />}

      {d.placements.length === 0 ? (
        <>
          {hasHardDecorOrCustom ? (
            <p className="muted" data-testid="export-design-summary">
              {t("designOnlySummary")}
              {cabinetCount > 0 ? ` (${t("cabinetsConfigured")}: ${cabinetCount})` : ""}
            </p>
          ) : (
            <p className="muted">{t("empty")}</p>
          )}
          {cabinetCount > 0 && b.totalLocal > 0 && (
            <section className="ex-summary">
              <div className="ex-total">
                <span className="muted small">{t("total")} · {t("cabinetsConfigured")} ({cabinetCount})</span>
                <b>
                  {local(b.totalLocal)}
                </b>
                <span className="muted small">{t("range")} {local(b.lowLocal)}–{Math.round(b.highLocal).toLocaleString("en")}</span>
                <span className="muted small">{t("retail")} {local(b.retailLowLocal)}–{Math.round(b.retailHighLocal).toLocaleString("en")}</span>
                {b.savingPct > 0 && <span className="ex-save">{t("save")} {b.savingPct}% · {local(b.savingLocal)}</span>}
                {wholeHomeMepStrip}
              </div>
              <div className="lines2">
                {explainBudget(b, m, lang).map((row) => (
                  <details key={row.key} open>
                    <summary>
                      <span>
                        {t(row.key)}
                        {row.key === "freight" &&
                          ` · ${fmtVolume(b.cbm, units)} · ${
                            cn
                              ? b.freightMode === "FCL" ? t("fclOwn") : t("lcl")
                              : b.freightMode === "FCL"
                                ? `${[b.fcl40 ? `${b.fcl40}×40HQ` : "", b.fcl20 ? `${b.fcl20}×20GP` : ""].filter(Boolean).join(" + ")} ${t("fclOwn")}`
                                : t("lcl")
                          }`}
                      </span>
                      <b>{row.cny !== undefined ? money(row.cny) : `${b.leadDays} + ${b.shipDays} ${t("days")}`}</b>
                    </summary>
                    <p>{domesticHow(row)}</p>
                  </details>
                ))}
              </div>
            </section>
          )}
          {villaSection}
          {tilingSection}
          {mepSection}
        </>
      ) : (
        <>
          <section className="ex-summary">
            <div className="ex-total">
              <span className="muted small">{t("total")}</span>
              <b>
                {local(b.totalLocal)}
              </b>
              <span className="muted small">{t("range")} {local(b.lowLocal)}–{Math.round(b.highLocal).toLocaleString("en")}</span>
              <span className="muted small">{t("retail")} {local(b.retailLowLocal)}–{Math.round(b.retailHighLocal).toLocaleString("en")}</span>
              {b.savingPct > 0 && <span className="ex-save">{t("save")} {b.savingPct}% · {local(b.savingLocal)}</span>}
              <p className="muted tiny">{why.range} {why.retail}</p>
              {wholeHomeMepStrip}
            </div>
            <div className="lines2">
              {explainBudget(b, m, lang).map((row) => (
                <details key={row.key} open>
                  <summary>
                    <span>
                      {t(row.key)}
                      {row.key === "freight" &&
                        ` · ${fmtVolume(b.cbm, units)} · ${
                          cn
                            ? b.freightMode === "FCL" ? t("fclOwn") : t("lcl")
                            : b.freightMode === "FCL"
                              ? `${[b.fcl40 ? `${b.fcl40}×40HQ` : "", b.fcl20 ? `${b.fcl20}×20GP` : ""].filter(Boolean).join(" + ")} ${t("fclOwn")}`
                              : t("lcl")
                        }`}
                    </span>
                    <b>{row.cny !== undefined ? money(row.cny) : `${b.leadDays} + ${b.shipDays} ${t("days")}`}</b>
                  </summary>
                  <p>{domesticHow(row)}</p>
                </details>
              ))}
            </div>
          </section>

          {villaSection}

          {shots.size > 0 && (
            <section>
              <h2>{t("renders")}</h2>
              <div className="ex-shots">
                {[...shots.values()].map((j) => (
                  <figure key={j.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={token ? `/api/renders/${j.id}/image?share=${encodeURIComponent(token)}` : `/api/renders/${j.id}/image`}
                      alt={roomName(j.roomId)}
                    />
                    <figcaption className="muted small">{roomName(j.roomId)}</figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          <section>
            <h2>{t("items")}</h2>
            <table className="ex-table">
              <thead>
                <tr>
                  <th>{t("item")}</th>
                  <th>{t("qty")}</th>
                  <th>{t(units === "imperial" ? "sizeIn" : "size")}</th>
                  <th>{t("origin")}</th>
                  <th className="num">{t("unit")}</th>
                  <th className="num">{t("sub")}</th>
                </tr>
              </thead>
              {rooms.map(({ key, floorCode, room, lines }) => (
                <tbody key={key}>
                  <tr className="ex-room">
                    <td colSpan={6}>
                      {floorCode ? <span className="villa-export-floor-tag">{floorCode}</span> : null}{" "}
                      {room.name[lang]} · {fmtArea(room.area, units)}
                    </td>
                  </tr>
                  {lines.map(({ it, n }) => (
                    <tr key={it.id}>
                      <td>
                        {it.name[lang]}
                        <div className="muted tiny">
                          {it.id} · {it.material}
                        </div>
                        <FeedbackWidget token={token} itemId={it.id} initial={d.feedback?.[it.id]} lang={lang} compact />
                      </td>
                      <td>{n}</td>
                      <td>
                        {fmtDims([it.w, it.d, it.h], units).replace(/ (cm|in)$/, "")}
                      </td>
                      <td>{it.city}</td>
                      <td className="num">{money(it.priceCny)}</td>
                      <td className="num">{money(it.priceCny * n)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </section>

          {tilingSection}

          {mepSection}

          {compliance.length > 0 && (
            <section>
              <h2>{t("checks")}</h2>
              <ul className="comp">
                {compliance.map((c, i) => (
                  <li key={i} className={c.level}>
                    {c.message[lang]}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {d.notes.length > 0 && (
            <section>
              <h2>{t("zhihu")}</h2>
              {d.notes.map((n, i) => (
                <a key={i} className="zh-note" href={n.url} target="_blank" rel="noreferrer">
                  <blockquote>{n.quote}</blockquote>
                  <QuoteGloss text={n.quote} lang={lang} />
                  <span className="muted tiny">@{n.author} ↗</span>
                </a>
              ))}
            </section>
          )}

          <section>
            <h2>{t("timeline")}</h2>
            <p>
              {cn
                ? timelineSummary(tl, lang)
                    .replace(/马上拼箱发货/g, "安排国内专线直发")
                    .replace(/即刻拼箱出貨/g, "安排國內專線直發")
                    .replace(/ship LCL right away/gi, "dispatch via domestic express line")
                : timelineSummary(tl, lang)}
            </p>
            <ol className="ex-timeline">
              {tl.milestones.map((ms) => (
                <li key={ms.step}>
                  <b>{ms.date}</b> {(cn && STEP_LABEL_CN[ms.step] ? STEP_LABEL_CN[ms.step]![lang] : STEP_LABEL[ms.step][lang])}
                </li>
              ))}
            </ol>
          </section>

          <section>
            <h2>{t("steps")}</h2>
            <ol className="ex-steps">
              {(cn ? STEPS_CN[lang] : STEPS[lang]).map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </section>

          <section>
            <h2>{t("quotes")}</h2>
            {reviews.length === 0 ? (
              <p className="muted small">{t("noQuotes")}</p>
            ) : (
              reviews.map(({ q, rv }) => (
                <div key={q.rfqNo} className="ex-rfq">
                  <div className="ex-rfq-head">
                    <b>{q.rfqNo} · {q.factory}</b>
                    <span className="muted small">¥{rv.computedTotal.toLocaleString("en")}{q.accepted ? " · ✓" : ""}</span>
                  </div>
                  <table className="ex-table">
                    <tbody>
                      {rv.lines.map((l) => (
                        <tr key={l.itemId}>
                          <td>{l.nameCN} ×{l.qty}</td>
                          <td className="num">{l.unit !== undefined ? `¥${l.unit}` : "—"}</td>
                          <td className="num muted">{l.deltaPct !== undefined ? `${l.deltaPct > 0 ? "+" : ""}${l.deltaPct}%` : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {rv.issues.length > 0 && <ul className="comp">{rv.issues.map((i, k) => <li key={k} className={i.level}>{i.message[lang]}</li>)}</ul>}
                </div>
              ))
            )}
          </section>

          {owner && <section className="ex-rfqs">
            <h2>{t("rfq")}</h2>
            <p className="muted small">{t("rfqHint")}</p>
            <ExportRfqSection
              designId={d.id}
              origin={origin}
              lang={lang}
              items={rfqs.map((r) => {
                const hit = issuedMap.get(r.no);
                return {
                  no: r.no,
                  factory: r.factory,
                  city: r.city,
                  text: r.text,
                  replyPath: hit ? `/q/${hit.token}` : null,
                };
              })}
            />
          </section>}

          <section className="ex-qc">
            <h2>{t("qc")}</h2>
            <ul className="ex-steps">{(cn ? QC_GENERAL_CN : QC_GENERAL).map((x, i) => <li key={i}>{x}</li>)}</ul>
            {qc.map((sec) => (
              <div key={sec.rfqNo} className="ex-rfq">
                <div className="ex-rfq-head"><b>{sec.rfqNo} · {sec.factory}</b></div>
                <ul className="ex-qc-list">
                  {sec.items.map((it) => (
                    <li key={it.id}>
                      <b>{it.id} {it.name} ×{it.qty}</b>
                      {it.checks.length > 0 && <ul>{it.checks.map((c, i) => <li key={i}>{c}</li>)}</ul>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>

          <section>
            <h2>{t("arrival")}</h2>
            <ol className="ex-steps">
              {(cn
                ? ARRIVAL_CN[lang](
                    d.placements.length,
                    d.placements.reduce((s, p) => s + (["bed", "wardrobe", "desk", "table", "shelf"].includes(findItem(p.itemId)?.shape ?? "") ? 2 : 1), 0),
                  )
                : arrivalChecklist(d, lang)
              ).map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ol>
          </section>

          <section>
            <h2>{T[cn ? "advisoryCn" : "advisory"][lang]}</h2>
            <p className="muted small">{T[cn ? "advisoryHintCn" : "advisoryHint"][lang]}</p>
            <ul className="advisory-list">
              {advisoriesForMarket(d.market).map((a) => (
                <li key={a.id}>
                  <span className={`chip ${a.verdict === "local" ? "warn" : a.verdict === "import" ? "ok" : ""}`}>
                    {T[a.verdict === "local" ? "verdictLocal" : a.verdict === "import" ? (cn ? "verdictImportCn" : "verdictImport") : "verdictEither"][lang]}
                  </span>
                  <b>{a.name[lang]}</b>
                  <p className="muted">{a.why[lang]}</p>
                  <p>{a.tip[lang]}</p>
                </li>
              ))}
            </ul>
          </section>

          {owner && <section className="no-print">
            <h2>{t("shareStory")}</h2>
            <div className="ex-rfq">
              <div className="ex-rfq-head">
                <span className="muted small">{t("shareHint")}</span>
                <span className="ex-actions">
                  <CopyButton text={article.body} label={t("copyArticle")} done={t("copied")} />
                  <PublishToZhihu body={article.body} lang={lang} />
                  <a
                    href={ZHIHU_S3_PLAZA_FEEDBACK_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn small-btn ghost no-print"
                    data-testid="export-zhihu-s3-project-link"
                  >
                    ★ {ZHIHU_S3_FEEDBACK_LABEL}
                  </a>
                </span>
              </div>
              <pre>{article.body}</pre>
            </div>
            <ZhihuQuestions designId={d.id} lang={lang} />
          </section>}

          {terms.length > 0 && (
            <section className="ex-glossary">
              <h2>{t("glossary")}</h2>
              <dl>
                {terms.map((x) => (
                  <div key={x.id}>
                    <dt>{x.label[lang]}</dt>
                    <dd>{x.plain[lang]}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </>
      )}
      <section className="ex-anchors" data-testid="export-anchors">
        <h2>{t("anchorsTitle")}</h2>
        <div className="ex-anchor-grid">
          {verifiedAnchors.map((a) => (
            <div key={a.id} className="ex-anchor-card verified">
              <div className="ex-anchor-head">
                <span className="chip ok">{t("anchorVerifiedBadge")}</span>
                <code>{a.code}</code>
              </div>
              <b>{a.title[lang]}</b>
              <div className="ex-anchor-metric">{a.metric[lang]}</div>
              <p className="muted small">{a.detail[lang]}</p>
            </div>
          ))}
          {boundaryAnchors.map((a) => (
            <div key={a.id} className="ex-anchor-card boundary">
              <div className="ex-anchor-head">
                <span className="chip warn">{t("anchorBoundaryBadge")}</span>
                <code>{a.code}</code>
              </div>
              <b>{a.title[lang]}</b>
              <div className="ex-anchor-metric">{a.metric[lang]}</div>
              <p className="muted small">{a.detail[lang]}</p>
            </div>
          ))}
        </div>
      </section>
      <p className="muted tiny ex-foot">{t("disclaimer")}</p>
    </main>
  );
}
