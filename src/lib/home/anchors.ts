// 真实法规/产业锚点 vs 示意参考边界，以及「可信 AI（AI 只能决策，不能算账）」分工定义。
import { tr } from "./electric/labels";
import type { I18n } from "./types";

export type AnchorCategory = "regulatory" | "industry" | "illustrative_boundary";

export type TrustAnchor = {
  id: string;
  category: AnchorCategory;
  markets: string[];
  code: string;
  title: I18n;
  metric: I18n;
  detail: I18n;
  sourceNote: I18n;
};

export const TRUST_ANCHORS: readonly TrustAnchor[] = [
  {
    id: "iras_gst_9",
    category: "regulatory",
    markets: ["SG"],
    code: "IRAS-GST-9%",
    title: tr(
      "Singapore IRAS Goods & Services Tax (GST)",
      "新加坡 IRAS 消费税（GST）",
      "新加坡 IRAS 消費稅（GST）",
      "シンガポール IRAS 消費税（GST）",
    ),
    metric: tr("9% statutory rate (from Jan 2024)", "9%（2024 年 1 月起现行法定税率）", "9%（2024 年 1 月起現行法定稅率）", "9%（2024年1月改定の法定税率）"),
    detail: tr(
      "Levied on the CIF landed customs value (goods + freight + insurance + applicable duty) when importing furniture into Singapore.",
      "按到岸完税价（CIF：货值 + 海运费 + 保险 + 适用关税）计税，已固化在确定性到岸价引擎中，不由 AI 估算。",
      "按到岸完稅價（CIF：貨值 + 海運費 + 保險 + 適用關稅）計稅，已固化喺確定性到岸價引擎，唔由 AI 估算。",
      "シンガポール輸入時の CIF 課税価格（商品＋海上運賃＋保険＋関税）に対して決定論エンジンで自動計算されます。",
    ),
    sourceNote: tr("IRAS statutory GST rate", "新加坡税务局 IRAS 现行法定税率", "新加坡稅務局 IRAS 現行法定稅率", "IRAS 法定税率"),
  },
  {
    id: "hdb_reno_rules",
    category: "regulatory",
    markets: ["SG"],
    code: "HDB-4RM-PERMIT",
    title: tr(
      "Singapore HDB Structural & Renovation Rules",
      "新加坡 HDB 装修与结构规范",
      "新加坡 HDB 裝修與結構規範",
      "シンガポール HDB 構造・改装規定",
    ),
    metric: tr(
      "4-Room ~90–97 m² · Bomb Shelter untouched · Permit required",
      "4-Room 约 90–97 m² · 承重墙/防空壕严禁拆改 · 须申请装修许可",
      "4-Room 約 90–97 m² · 承重牆/防空壕嚴禁拆改 · 須申請裝修許可",
      "4-Room 約90–97 m²・シェルター改変禁止・改装許可必須",
    ),
    detail: tr(
      "Typical 4-Room BTO/resale flats span ~90–97 m². Structural walls and the Household Shelter (Bomb Shelter) must never be hacked or drilled improperly; an HDB Renovation Permit is required prior to works.",
      "4-Room 典型套内约 90–97 m²；承重墙与防空壕（Bomb Shelter）严禁拆改或违规钻孔，进场前须向 HDB 提交装修许可（Renovation Permit）。",
      "4-Room 典型套內約 90–97 m²；承重牆同防空壕（Bomb Shelter）嚴禁拆改或違規鑽孔，進場前須向 HDB 提交裝修許可（Renovation Permit）。",
      "4-Room は約 90–97 m²。耐力壁と家庭用防空シェルターの解体・無許可穿孔は厳禁で、着工前に HDB 改装許可が必要です。",
    ),
    sourceNote: tr("HDB Renovation Guidelines", "新加坡建屋发展局 HDB 装修指引", "新加坡建屋發展局 HDB 裝修指引", "HDB リノベーション規定"),
  },
  {
    id: "foshan_board_standard",
    category: "industry",
    markets: ["ALL"],
    code: "FOSHAN-1220x2440",
    title: tr(
      "Foshan Custom Panel Cutlist Standard",
      "佛山板式定制开料标准",
      "佛山板式訂造開料標準",
      "仏山ボード家具カット基準",
    ),
    metric: tr(
      "1220 × 2440 mm sheet · 4 mm saw kerf · MaxRects/Guillotine",
      "1220 × 2440 mm 标准大板 · 4 mm 锯路损耗 · 二维排料算法",
      "1220 × 2440 mm 標準大板 · 4 mm 鋸路損耗 · 二維排料演算法",
      "1220 × 2440 mm 原板・刃幅 4 mm・2D ネスティング最適化",
    ),
    detail: tr(
      "Standard 4×8 ft (1220 × 2440 mm) Foshan mill sheets with 4 mm saw-blade kerf allowance. Sheet counts, grain locks, and utilization % are computed by deterministic MaxRects/Guillotine 2D nesting.",
      "采用佛山工厂常规 1220 × 2440 mm 大板与 4 mm 锯路损耗，由 MaxRects / Guillotine 确定性二维排料算法精确计算用板张数、顺纹约束与板材利用率。",
      "採用佛山工廠常規 1220 × 2440 mm 大板同 4 mm 鋸路損耗，由 MaxRects / Guillotine 確定性二維排料演算法精確計算用板張數同利用率。",
      "標準 1220×2440mm 原板と鋸刃ロス 4mm を前提に、MaxRects／Guillotine 2D ネスティングで必要枚数と歩留まりを厳密計算します。",
    ),
    sourceNote: tr("Foshan panel-mill CNC standard", "佛山板式定制厂通用数控开料规范", "佛山板式訂造廠通用數控開料規範", "仏山家具工場 CNC 基準"),
  },
  {
    id: "lcl_freight_rule",
    category: "industry",
    markets: ["ALL"],
    code: "LCL-CBM-RULE",
    title: tr(
      "Cross-Border LCL Sea Freight Billing Rule",
      "跨境海运拼箱（LCL）计费规则",
      "跨境海運拼箱（LCL）計費規則",
      "国際海上混載（LCL）運賃ルール",
    ),
    metric: tr(
      "Greater of CBM or volumetric weight + customs & last-mile",
      "按立方米（CBM）或体积重取大 + 起运/目的港报关清关派送",
      "按立方米（CBM）或體積重取大 + 起運/目的港報關清關派送",
      "CBM・容積重量の大きい方＋通関・現地配送費",
    ),
    detail: tr(
      "Billed on the greater of actual cubic metres (CBM) or volumetric weight, stacked with origin export customs, destination import clearance, and local last-mile delivery—auto-switching to FCL when cheaper.",
      "按立方米（CBM）或体积重取大计费，叠加起运港拖车报关、目的港清关与本地派送费；当整柜（20GP/40HQ）更划算时由程序自动切换比价。",
      "按立方米（CBM）或體積重取大計費，疊加起運港拖車報關、目的港清關同本地派送費；整櫃更抵時由程式自動切換比價。",
      "実容積（CBM）または容積重量の大きい方で課金し、輸出入通関・現地配送を加算。貸切コンテナ（FCL）が安い場合は自動切替します。",
    ),
    sourceNote: tr("Standard international LCL consolidation practice", "跨境海运拼箱行业通用计费规则", "跨境海運拼箱行業通用計費規則", "国際海上混載の標準実務"),
  },
  {
    id: "illustrative_price_boundary",
    category: "illustrative_boundary",
    markets: ["ALL"],
    code: "HONEST-BOUNDARY",
    title: tr(
      "Honest Disclosure: Illustrative Pricing Boundary",
      "诚实声明：示意参考数据边界",
      "誠實聲明：示意參考數據邊界",
      "透明性開示：参考価格データの範囲",
    ),
    metric: tr(
      "Factory confirmation on /factory governs final contract price",
      "参考价与历史拼单折扣为示意基准 · 最终成交以 /factory 工厂确认为准",
      "參考價同歷史拼單折扣為示意基準 · 最終成交以 /factory 工廠確認為準",
      "カタログ単価は参考値・最終金額は /factory 工場確定見積が正",
    ),
    detail: tr(
      "Catalog ex-factory reference prices, exchange rates, freight unit rates, and historical group-buy tier discounts are illustrative benchmarks. Final binding prices are confirmed directly by Foshan factories inside the /factory workbench.",
      "单品出厂参考价、汇率与历史拼单阶梯折扣均为示意基准，方便业主前置核算到岸区间；最终成交金额、交期与包装条款以佛山工厂在 /factory 工作台确认的正式报价为准。",
      "單品出廠參考價、匯率同歷史拼單階梯折扣均為示意基準，方便業主前置核算到岸區間；最終成交金額以佛山工廠喺 /factory 工作台確認嘅正式報價為準。",
      "商品単価・為替・共同購入割引は概算用の参考基準です。最終契約金額・納期は仏山工場が /factory ポータルで確定した見積が適用されます。",
    ),
    sourceNote: tr("Zero-hidden-assumption transparency policy", "公开透明边界声明", "公開透明邊界聲明", "透明性ポリシー"),
  },
];

export function anchorsForMarket(market: string): { verified: TrustAnchor[]; boundaries: TrustAnchor[] } {
  const code = market.toUpperCase();
  const applicable = TRUST_ANCHORS.filter((a) => a.markets.includes("ALL") || a.markets.includes(code));
  return {
    verified: applicable.filter((a) => a.category !== "illustrative_boundary"),
    boundaries: applicable.filter((a) => a.category === "illustrative_boundary"),
  };
}

export const AI_DIVISION_POLICY = {
  badge: tr(
    "Trusted AI · AI Decides, Engine Calculates",
    "可信 AI · AI 只能决策，不能算账",
    "可信 AI · AI 只能決策，不能算賬",
    "信頼 AI · AI は判断のみ、計算は決定論エンジン",
  ),
  zeroHallucination: tr(
    "Zero AI-fabricated prices or dimensions",
    "AI 零编造金额与尺寸",
    "AI 零編造金額與尺寸",
    "金額・寸法の AI 捏造ゼロ",
  ),
  aiRoleLabel: tr("AI Decision", "AI 决策", "AI 決策", "AI の判断"),
  engineRoleLabel: tr("Deterministic Engine", "确定性引擎核定", "確定性引擎核定", "決定論エンジン確定"),
  aiRoleDesc: tr(
    "Reads family constraints & style intent, selects tools:",
    "理解家庭画像与预算约束，调用工具：",
    "理解家庭畫像與預算約束，呼叫工具：",
    "家族構成と制約を理解しツールを選択：",
  ),
  engineRoleDesc: tr(
    "Dimensions, 3D zero-clipping checks, 1220×2440 mm BOM cutlists, landed-cost & 9% GST math, and verbatim Zhihu quotes are computed strictly by TypeScript code.",
    "所有尺寸、3D 零穿模校核、定制柜 BOM 排料、到岸价/税费算术及知乎原话核对均由 TypeScript 确定性程序算定，AI 不得篡改或编造数字。",
    "所有尺寸、3D 零穿模校核、訂造櫃 BOM 排料、到岸價/稅費算術及知乎原話核對均由 TypeScript 確定性程式算定，AI 不得篡改或編造數字。",
    "寸法・3D 干渉チェック・板取り BOM・到着費用／GST 計算・知乎原文照合はすべて決定論的 TypeScript コードが算出します。",
  ),
};

export type ToolResponsibilityBucket = "spatial" | "cost_bom" | "compliance_zhihu" | "decision";

const SPATIAL_TOOLS = new Set([
  "place_item",
  "place_items",
  "remove_item",
  "clear_room",
  "replace_item",
  "auto_electrical",
  "auto_plumbing",
  "auto_heating",
  "set_room_tiling",
  "set_wall_tiling",
  "auto_tiling",
  "add_cabinet",
  "auto_cabinets",
  "check_spatial_clearance",
  "set_room_ceiling",
  "set_feature_wall",
  "auto_ceiling_wall",
  "set_lighting_mood",
  "simulate_lighting",
  "sun_study",
  "configure_opening",
  "auto_openings",
  "add_level_staircase",
]);

const COST_BOM_TOOLS = new Set([
  "get_budget",
  "fit_budget",
  "pool_estimate",
  "estimate_materials",
  "get_cabinet_bom",
  "optimize_budget_sandbox",
  "compare_style_themes",
  "review_reno_quote",
  "review_freight_quote",
  "match_set",
]);

const COMPLIANCE_ZHIHU_TOOLS = new Set([
  "zhihu_experience",
  "zhihu_perspectives",
  "estate_insights",
  "audit_contract",
  "audit_balcony_enclosure",
]);

export function classifyToolResponsibility(toolName: string): ToolResponsibilityBucket {
  if (SPATIAL_TOOLS.has(toolName)) return "spatial";
  if (COST_BOM_TOOLS.has(toolName)) return "cost_bom";
  if (COMPLIANCE_ZHIHU_TOOLS.has(toolName)) return "compliance_zhihu";
  return "decision";
}
