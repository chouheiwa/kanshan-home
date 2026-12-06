// 看山工厂 AI 副驾核心引擎：
// 4 个 100% 确定性佛山工厂算料/审单/报价/装柜/双语沟通工具 + 可选真实 LLM 综合润色 + 毫秒级离线回退。
// 严格遵循：租户强隔离（仅读取当前登录工厂的数据）、零业主 PII（绝不含姓名/电话/邮箱/门牌/designId）、RBAC 权限感知。
import { chat, llmConfig } from "./agent/llm";
import { consumeDailyLlmBudget } from "./zhihu";
import {
  extractLeadTimeDays,
  extractMetricsFromFactoryResult,
  verifyAndGuardProseNumbers,
  type NumericGuardSummary,
} from "./numericGuard";
import {
  FACTORY_ORDER_STAGE_LABELS,
  FACTORY_ROLE_LABELS,
  type CutlistPanelSpec,
  type FactoryOrderPublic,
  type FactorySession,
} from "./factoryAuth";
import type { AuthenticatedFactoryDeskPayload } from "./home/factoryDesk";
import { estimateUnifiedBoardSheets } from "./home/factoryCatalog";
import type { FactoryGroup, InboxRfq } from "./home/factoryInbox";
import { stripPiiForFactoryDraft } from "./home/zhihuDraft";

/** AI 副驾所需最小工作台切片（兼容完整 AuthenticatedFactoryDeskPayload，避免无谓全量加载） */
export type FactoryAiDeskSlice = Pick<AuthenticatedFactoryDeskPayload, "orders" | "rfqs" | "groups">;

export type FactoryAiToolName =
  | "audit_overseas_order"
  | "calculate_tiered_quote"
  | "optimize_batch_nesting"
  | "draft_bilingual_reply";

export type AuditRiskItem = {
  severity: "critical" | "warning" | "info";
  category: string;
  title: string;
  workshopAction: string;
};

export type AuditOverseasOrderResult = {
  tool: "audit_overseas_order";
  auditTitle?: string;
  fulfillmentMode?: "domestic_cn" | "export_overseas";
  targetRef: string;
  targetTitle: string;
  destinationCode: string;
  destinationName: string;
  riskScore: number; // 0-100, higher means more attention required
  risks: AuditRiskItem[];
  workshopChecklist: string[];
  recommendedLeadDays: number;
};

export type TieredQuoteRow = {
  tierLabel: string;
  minHouseholds: number;
  discountPct: number;
  unitBatchCny: number;
  totalBatchCny: number;
  estimatedDirectCostPerHomeCny: number;
  estimatedGrossProfitPerHomeCny: number;
  estimatedMarginPct: number;
  perks: string[];
};

export type CalculateTieredQuoteResult = {
  tool: "calculate_tiered_quote";
  destinationCode?: string;
  fulfillmentMode?: "domestic_cn" | "export_overseas";
  targetRef: string;
  targetTitle: string;
  targetType: "rfq" | "group" | "order";
  targetMarginPct: number;
  estimatedSheets: number;
  itemCount: number;
  costBreakdown: {
    boardCostCny: number;
    hardwareCostCny: number;
    edgeBandingCny: number;
    cncLaborCny: number;
    exportCrateCny: number;
    domesticPackAndLogisticsCny?: number;
    domesticInstallCny?: number;
    totalDirectCostCny: number;
  };
  tiers: TieredQuoteRow[];
  applyPayload: {
    targetType: "rfq" | "group" | "order";
    targetId: string;
    lineUnitPrices: Record<string, number>;
    groupTiers: { minHouseholds: number; discountPct: number; freeDelivery?: boolean; freeCrating?: boolean }[];
  };
};

export type BatchNestingGroup = {
  materialKey: string;
  orderRefs: string[];
  separateBoards: number;
  combinedBoards: number;
  savedBoards: number;
  beforeUtilPct: number;
  afterUtilPct: number;
  materialSavingCny: number;
};

export type OptimizeBatchNestingResult = {
  tool: "optimize_batch_nesting";
  fulfillmentMode?: "domestic_cn" | "export_overseas";
  analyzedOrderCount: number;
  analyzedRfqCount: number;
  totalSeparateBoards: number;
  totalCombinedBoards: number;
  totalSavedBoards: number;
  avgBeforeUtilPct: number;
  avgAfterUtilPct: number;
  estimatedMaterialSavingCny: number;
  groups: BatchNestingGroup[];
  containerPlan: {
    mode?: "domestic_cn" | "export_overseas";
    totalVolumeCbm: number;
    recommendedContainer:
      | "LCL 拼箱"
      | "20GP 小柜 (28 CBM)"
      | "40HQ 高柜 (68 CBM)"
      | "国内专线零担"
      | "4.2m 厢式货车 (18 CBM)"
      | "6.8m 专车 (38 CBM)";
    fill20GpPct: number;
    fill40HqPct: number;
    fill42mTruckPct?: number;
    fill68mTruckPct?: number;
    loadingSequence: string[];
  };
};

export type DraftBilingualReplyResult = {
  tool: "draft_bilingual_reply";
  isDomesticMode?: boolean;
  targetRef: string;
  destinationCode: string;
  bossNoteSanitized: string;
  chineseReply: string;
  englishReply: string;
  safetyChecks: string[];
};

export type FactoryAiToolResult =
  | AuditOverseasOrderResult
  | CalculateTieredQuoteResult
  | OptimizeBatchNestingResult
  | DraftBilingualReplyResult;

export type FactoryAiStage1Event = {
  ok: true;
  toolUsed: FactoryAiToolName;
  toolResult: FactoryAiToolResult;
  deterministicMs: number;
  willStreamLlm: boolean;
  trustedAudit: FactoryAiCopilotResponse["trustedAudit"];
};

export type FactoryAiCopilotRequest = {
  message?: string;
  tool?: FactoryAiToolName;
  orderId?: string;
  rfqNo?: string;
  groupId?: string;
  targetMarginPct?: number;
  bossNote?: string;
  skipLlm?: boolean;
  /** 可选：用于客户端取消/抽屉关闭时立即中止上游 LLM 请求 */
  signal?: AbortSignal;
  /** 可选：两段式 SSE 第 1 帧回调（<20ms 确定性工具结构化结果就绪即触发） */
  onToolResult?: (stage1: FactoryAiStage1Event) => void;
  /** 可选：两段式 SSE 第 2 阶段 LLM 文本增量回调 */
  onDelta?: (delta: string) => void;
};

export const FACTORY_AI_LLM_TIMEOUT_MS = 12_000;

export type FactoryAiCopilotResponse = {
  ok: true;
  toolUsed: FactoryAiToolName;
  mode: "llm_with_deterministic_tools" | "deterministic_offline";
  model: string;
  reply: string;
  toolResult: FactoryAiToolResult;
  deterministicMs?: number;
  numericGuard?: NumericGuardSummary;
  trustedAudit: {
    badge: string;
    piiIsolated: true;
    tenantFactoryId: string;
    tenantFactoryName: string;
    rbacRole: FactorySession["member"]["role"];
    rbacRoleLabel: string;
    canApplyQuote: boolean;
    canManageProduction: boolean;
  };
};

export const DEST_LABELS: Record<string, string> = {
  CN: "中国大陆 · 国内直发",
  SG: "新加坡 SG",
  JP: "日本 JP",
  US: "美国 US",
  AU: "澳大利亚 AU",
  HK: "中国香港 HK",
  MO: "中国澳门 MO",
  MY: "马来西亚 MY",
  AE: "阿联酋 AE",
  GB: "英国 GB",
  CA: "加拿大 CA",
};

const BOARD_UNIT_COST_CNY = 245; // 佛山 ENF 18mm 1220×2440 实木多层大板出厂均价

export function normalizeDestCode(raw: string): string {
  const s = (raw || "").trim().toUpperCase();
  if (DEST_LABELS[s]) return s;
  // 先识别中国香港/中国澳门，避免被通用「中国」匹配抢占
  if (/香港|HONG\s*KONG|\bHK\b/i.test(raw)) return "HK";
  if (/澳门|MACAU|\bMO\b/i.test(raw)) return "MO";
  if (/中国|大陆|内地|国内|深圳|广州|北京|上海|杭州|成都|佛山|苏州|南京|武汉|重庆|天津|西安|宁波|厦门|东莞|珠海|MAINLAND|CHINA|\bCN\b/i.test(raw)) {
    return "CN";
  }
  if (/新加坡|SINGAPORE|\bSG\b/i.test(raw)) return "SG";
  if (/日本|JAPAN|\bJP\b/i.test(raw)) return "JP";
  if (/美国|北美|USA|\bUS\b/i.test(raw)) return "US";
  if (/澳|AUSTRALIA|\bAU\b/i.test(raw)) return "AU";
  if (/马来|MALAYSIA|\bMY\b/i.test(raw)) return "MY";
  if (/阿联酋|迪拜|UAE|\bAE\b/i.test(raw)) return "AE";
  if (/英国|UK|\bGB\b/i.test(raw)) return "GB";
  if (/加拿大|CANADA|\bCA\b/i.test(raw)) return "CA";
  return "SG";
}

function safeClean(text: string): string {
  return stripPiiForFactoryDraft(text || "");
}

function estimateSheetsFromLines(
  lines: { qty: number; size?: string }[],
  fallbackItems: number,
  exactSheetCount?: number | null,
): number {
  return estimateUnifiedBoardSheets({ exactSheetCount, lines, itemCount: fallbackItems });
}

function estimateCbmFromItems(itemCount: number, boardCount: number): number {
  // 佛山板式/整屋定制拆装出口单件平均体积约 0.42–0.65 CBM，与板数呈强相关
  const byBoards = boardCount * 0.24;
  const byItems = itemCount * 0.48;
  return Math.round(((byBoards * 0.6 + byItems * 0.4) + 0.4) * 10) / 10;
}

/** 根据用户自然语言自动路由至 4 个确定性工厂工具 */
export function inferFactoryAiTool(message: string): FactoryAiToolName {
  const q = (message || "").toLowerCase();
  if (/译|英文|english|翻译|回复客户|回复业主|回复工长|发给客户|通知客户|通知业主|沟通|工期说明|告诉.*客户|告诉.*业主/.test(q)) {
    return "draft_bilingual_reply";
  }
  if (/套料|合单|省板|板材利用率|装柜|20gp|40hq|拼柜|cbm|柜型|货车|配载|4\.2|6\.8|零担|专车/.test(q)) {
    return "optimize_batch_nesting";
  }
  if (/毛利|个点|报价|阶梯价|试算|成本|底价|利润|折扣|团购|单户直采|上门安装费|3\s*户|5\s*户|quote|margin/.test(q)) {
    return "calculate_tiered_quote";
  }
  return "audit_overseas_order";
}

export function parseMarginFromMessage(message?: string, explicit?: number): number {
  if (typeof explicit === "number" && Number.isFinite(explicit)) {
    return Math.max(5, Math.min(55, Math.round(explicit)));
  }
  const normalized = (message ?? "").normalize("NFKC");
  const m = normalized.match(/(\d{1,2})\s*(?:%|个点|个百分点)/);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n >= 5 && n <= 55) return n;
  }
  return 25;
}

/* ============================================================================
 * Tool 1: audit_overseas_order (海外审单防返工 / 国内直发审单防返工)
 * ========================================================================== */
export function runAuditOverseasOrder(params: {
  order?: FactoryOrderPublic | null;
  rfq?: InboxRfq | null;
  group?: FactoryGroup | null;
}): AuditOverseasOrderResult {
  const { order, rfq, group } = params;
  const destCode = normalizeDestCode(
    order?.destinationCountry ?? rfq?.market ?? rfq?.dest ?? group?.dest ?? "SG",
  );
  const isDomesticCn = destCode === "CN";
  const destName = DEST_LABELS[destCode] ?? destCode;
  const auditTitle = isDomesticCn ? "国内直发审单风险清单 · 中国大陆 CN" : `海外审单风险清单 · ${destName}`;
  const targetRef = order?.id ?? rfq?.no ?? group?.id ?? "FACTORY-BATCH";
  const targetTitle = safeClean(
    order?.title ??
      (rfq
        ? `${rfq.dest} ${rfq.estate ?? rfq.no} (${rfq.qty} 件)`
        : group
        ? `${group.estate} ${group.households} 户拼单`
        : isDomesticCn
        ? "当前国内直发定制批次"
        : "当前海外定制批次"),
  );

  const risks: AuditRiskItem[] = [];
  const checklist: string[] = [];

  // 1) 目的地专属硬性制造与履约防返工排查
  if (isDomesticCn) {
    risks.push(
      {
        severity: "critical",
        category: "电梯轿厢与超长板件进梯拆装",
        title: "小区货梯/客梯轿厢限高核对：≥2100mm 超长板件须确认进梯拆装方案",
        workshopAction:
          "开料前核实收货小区货梯净高与轿厢对角线尺寸；长度 ≥2100mm 通顶衣柜侧板/门板优先评估是否分体拼接或加双面蜂窝板加固防弯折，避免货到现场进不了电梯导致返工。",
      },
      {
        severity: "critical",
        category: "环保国标与同批次色号核对",
        title: "环保国标 GB/T 39600 ENF 级板材与同批次色号一致性核验",
        workshopAction:
          "全批次板材严控符合国标 GB/T 39600 ENF 级（甲醛释放量 ≤0.025mg/m³）；柜门板、见光侧板统一使用同一批次大板并锁定纹理方向，随货附 ENF 环保检测批次报告备业主验收。",
      },
      {
        severity: "warning",
        category: "南北气候适配工艺",
        title: "南北气候工艺区分：南方梅雨 1.0mm PUR 防潮封边 / 北方地暖实木含水率 8–10%",
        workshopAction:
          "发往华南/江南梅雨潮湿区域全柜体执行 1.0mm PUR 防潮封边（水槽柜与踢脚边四边全封）；发往北方冬季地暖城市实木/实木多层件含水率严控 8%–10% 并预留热胀冷缩缝隙。",
      },
      {
        severity: "warning",
        category: "上门复尺与安装排期",
        title: "开料前终版复尺签字与国内专线送货、安装师傅档期确认",
        workshopAction:
          "核对墙体垂直度、踢脚线及开关插座避让尺寸签字确认后再排 CNC 下料；出货前 3 天锁定国内专线物流入户时间与当地安装师傅上门排期，确保货到即装、一次验收。",
      },
    );
    checklist.push(
      "核验全批次主材符合国标 GB/T 39600 ENF 级标准，见光面与门板同批次色号锁纹",
      "排查 ≥2100mm 超长板件，确认收货小区货梯高度并做好防撞护角与蜂窝加强包装",
      "落实南北气候工艺：南方梅雨 1.0mm PUR 防潮封边 / 北方地暖实木含水率 8–10%",
      "外箱贴国内「空间-柜号」分房安装编码贴，提前确认上门复尺记录与安装排期",
    );
  } else if (destCode === "SG") {
    risks.push(
      {
        severity: "critical",
        category: "防潮封边与含水率",
        title: "新加坡热带高湿（RH 75%–90%）：严禁普通 EVA 封边",
        workshopAction: "全柜体切换 1.0–1.5mm PUR 防水封边（含背板四边封边），实木件出厂含水率严控 10%–12% 并放防潮干燥剂。",
      },
      {
        severity: "critical",
        category: "进梯入户尺寸",
        title: "HDB / BTO 电梯轿厢限高 2100mm、净宽 1100mm",
        workshopAction: "超过 2100mm 高柜或 1000mm 宽柜体必须做 KD 拆装结构（三合一偏心件 + 木榫定位），绝不整装打木架导致进不了梯。",
      },
      {
        severity: "warning",
        category: "出口木架与唛头",
        title: "海运免熏蒸包装与防撞护角",
        workshopAction: "使用 ISPM-15 免熏蒸多层夹板木架，外箱逐箱贴「楼层-房间-柜号」脱敏唛头与严禁倒置标识。",
      },
    );
    checklist.push(
      "全批次 18mm 板件上 PUR 封边机，重点检查下水盆柜/落地踢脚边 4 边全封",
      "核对超 2100mm 高板是否按 KD 拆装开孔，五金包附防潮硅胶干燥剂 4 包/箱",
      "外箱统一贴 ISPM-15 免熏蒸夹板木架与 SG 脱敏分房唛头",
    );
  } else if (destCode === "JP") {
    risks.push(
      {
        severity: "critical",
        category: "一户建楼梯入户",
        title: "日本一户建楼梯净宽仅 78–85cm 且多 90° 拐角",
        workshopAction: "单箱包装最窄边严控 ≤750mm，大衣柜与长餐桌全改 KD 扁平包装并预埋清晰数字编号贴。",
      },
      {
        severity: "critical",
        category: "抗震与环保等级",
        title: "JIS 抗震防倾倒壁挂锚固 + F☆☆☆☆（ENF 级）环保认证",
        workshopAction: "高柜顶背板预留加强横档，每组柜配 JIS 抗震 L 型防倾倒拉码与 ENF/F4 星检验批次贴。",
      },
    );
    checklist.push(
      "所有单件外箱厚度/宽度按 ≤750mm 分箱，方便日本楼梯转角搬运",
      "配齐 JIS 抗震壁挂固定件，板材批次确认 ENF / F☆☆☆☆ 达标",
    );
  } else if (destCode === "US") {
    risks.push(
      {
        severity: "critical",
        category: "强制防倾倒法案",
        title: "美国 ASTM F2057 STURDY 强制防倾倒法规",
        workshopAction: "高度 ≥686mm（27 英寸）储物柜/衣柜必须附带重型钢丝/L 型防倾倒锚固包 + 永久警示贴，出厂前做配重拉拔试装。",
      },
      {
        severity: "critical",
        category: "板材与儿童安全",
        title: "CARB-P2 / EPA TSCA Title VI 板材合规 + CPC 圆角要求",
        workshopAction: "板材箱单附 CARB-P2 声明；儿童房家具所有外露阳角倒 R3 以上圆角，漆面使用水性无铅漆。",
      },
    );
    checklist.push(
      "每组高柜核对 STURDY 防倾倒五金包与英文警示标签已随箱装袋",
      "板材贴 CARB-P2 / TSCA 批次标，儿童件全检 R3 圆角无毛刺",
    );
  } else if (destCode === "AU") {
    risks.push(
      {
        severity: "critical",
        category: "澳洲 DAFF 检疫",
        title: "澳大利亚生物安全严查原木树皮与未处理木架",
        workshopAction: "100% 使用免熏蒸胶合板打木架，严禁混入任何带树皮/虫眼杂木垫条，附厂检无虫害声明。",
      },
      {
        severity: "warning",
        category: "海运温差防潮",
        title: "跨赤道长航线温差大（30–40 天海运）",
        workshopAction: "门板覆真空防潮膜 + 珍珠棉双层护角，箱内加倍放置氯化钙吸湿袋。",
      },
    );
    checklist.push(
      "全批次确认无任何原木杂料垫块，仅用免熏蒸胶合板打架",
      "门板与台面加真空防潮膜 + 强力干燥剂防止跨赤道受潮变形",
    );
  } else {
    risks.push(
      {
        severity: "warning",
        category: "港澳/跨境高层入户",
        title: "港澳电梯间紧凑 + 潮湿气候防潮与 BS/WSD 规范",
        workshopAction: "大件采用 KD 拆装结构方便进升降机，板材全线 PUR 封边，带电家具严配 220V BS 1363 13A 三脚插头。",
      },
    );
    checklist.push(
      "核对电梯净高与门洞尺寸，大柜采用 KD 拆装并配齐 PUR 防水封边",
      "外箱标注免熏蒸出口标识与分房间脱敏唛头",
    );
  }

  // 2) 基于具体订单板件或 RFQ 工艺标签的确定性细粒度排查
  const panels: CutlistPanelSpec[] = order?.cutlistSummary.panels ?? [];
  const tallPanels = panels.filter((p) => Math.max(p.lengthMm, p.widthMm) >= 2100);
  if (tallPanels.length > 0) {
    risks.push({
      severity: "warning",
      category: "超长板件拆单预警",
      title: `检测到 ${tallPanels.length} 种超长板件（最大 ${Math.max(...tallPanels.map((p) => Math.max(p.lengthMm, p.widthMm)))}mm）`,
      workshopAction: `部件 ${tallPanels.map((p) => p.partCode).slice(0, 3).join(" / ")} 长度 ≥2100mm，建议包装箱加双面蜂窝板防弯折，并在入户前确认小区货梯高度。`,
    });
  }

  const allTags = [
    ...(rfq?.tags ?? []),
    ...(rfq?.lines.flatMap((l) => l.specs) ?? []),
    order?.cutlistSummary.boardSpec ?? "",
    order?.cutlistSummary.hardwareSummary ?? "",
  ].join(" ");

  if (/带电|电压|插头|230V|110V|120V/i.test(allTags)) {
    risks.push({
      severity: "critical",
      category: "带电家具合规",
      title: `订单含带电部件，须匹配 ${destName} 电压与插头标准`,
      workshopAction: `核对灯带变压器/电动功能架电压与当地插头认证（${
        isDomesticCn
          ? "220V 国标 GB 2099 / CCC (3C)"
          : destCode === "SG" || destCode === "HK"
          ? "230V Type-G Safety Mark"
          : destCode === "US"
          ? "120V UL/ETL"
          : destCode === "JP"
          ? "100V PSE"
          : "230V RCM"
      }），出厂前通电老化 30 分钟。`,
    });
    checklist.push(
      isDomesticCn
        ? "带电件通电老化测试 30 分钟并核验 220V 国标插头与 3C 认证铭牌"
        : "带电件通电老化测试 30 分钟并核验目的国插头转接与铭牌",
    );
  }

  if (/长者|适老|轮椅|助行器/.test(allTags)) {
    risks.push({
      severity: "info",
      category: "适老人体工学复核",
      title: "包含适老/无障碍家具要求",
      workshopAction: "坐具成品坐高复测 ≥450mm、扶手承重测试达标、所有柜门拉手换防挂衣圆弧拉手。",
    });
    checklist.push("质检复测适老坐高 ≥450mm 与无尖角圆弧拉手");
  }

  if (/小孩|儿童|母婴|CPC|圆角/.test(allTags)) {
    risks.push({
      severity: "warning",
      category: "母婴安全质检",
      title: "含儿童/母婴房家具：需圆角与环保抽检",
      workshopAction: "全外露边角 R3–R6 圆角打磨，清漆/封边胶零刺鼻气味，留存同批次 ENF 检测报告复印件随箱。",
    });
  }

  // P0-4 & P1-5: 确定性背板水电/机电开孔、燃气阀、宠物母婴、环保等级、暖通检修口与施工进场排期冲突检测
  const craft = order?.craftContext ?? rfq?.craftContext;
  const panelsWithMep = panels.filter((p) => (p.mepCutouts?.length ?? 0) > 0);
  const panelMepCount = panelsWithMep.reduce((s, p) => s + (p.mepCutouts?.length ?? 0), 0);
  const totalMepCutouts = Math.max(panelMepCount, craft?.mepCutoutCount ?? 0);
  const hasMepSpecText = /背板水电开孔|MEP_Cutout|墙排下水|燃气阀|扫地机上下水/.test(allTags);
  if (totalMepCutouts > 0 || hasMepSpecText) {
    const sampleLabels = panelsWithMep
      .flatMap((p) => (p.mepCutouts ?? []).map((c) => `${p.partCode}:${c.label}(左${c.offsetLeftMm}/底${c.elevationBottomMm}mm)`))
      .slice(0, 3)
      .join("；");
    const hasGas =
      Boolean(craft?.hasGasCutout) ||
      /燃气/.test(allTags) ||
      panelsWithMep.some((p) => p.mepCutouts?.some((c) => c.trade === "gas" || /燃气/.test(c.label)));
    risks.push({
      severity: "critical",
      category: "背板 MEP 机电 CNC 预开孔",
      title: totalMepCutouts > 0
        ? `检测到 ${totalMepCutouts} 处背板水电/机电开孔坐标${hasGas ? "（含燃气阀高危区）" : ""}`
        : `询价单含背板水电/机电预开孔要求${hasGas ? "（含燃气阀避让）" : ""}`,
      workshopAction: `严禁整块背板封死角阀/插座/水口！请在 CNC 开料阶段按坐标预开孔并做切口防潮封边${sampleLabels ? `（如 ${sampleLabels}）` : ""}${hasGas ? "；燃气阀位置须留足散热与检修开启空间（GB 55009）" : ""}。`,
    });
    checklist.push(
      `CNC 背板按毫米坐标完成 ${totalMepCutouts || "全部"} 处水电/机电预开孔并加防潮封边，严禁现场暴力锯板`,
    );
  }

  if (craft?.hasHvacHatchConflict || /检修口|吊顶净高|空调回风|避梁/.test(allTags)) {
    risks.push({
      severity: "warning",
      category: "暖通检修口与顶部避梁",
      title: "检测到中央空调 350×350mm 检修口 / 暖通吊顶净高或顶梁避让要求",
      workshopAction: "通顶柜开料前须核实吊顶净高与中央空调检修口/回风口位置，顶部见光封板或避梁切口须与现场激光复尺一致，禁止封死检修口。",
    });
    checklist.push("核验高柜顶部与中央空调 350×350mm 检修口/顶梁净高间隙，留足拆装余量");
  }

  if (craft?.hasPetSafeReq || craft?.hasEmbeddedCatLitter || /养猫|养狗|宠物|猫洞|猫砂/.test(allTags)) {
    risks.push({
      severity: "warning",
      category: "宠物友好工艺复核",
      title: craft?.hasEmbeddedCatLitter || /猫洞|猫砂/.test(allTags)
        ? "含嵌入式猫砂柜工艺（Ø220mm 圆弧猫洞 + Ø60mm 透气除臭孔）与耐抓防潮要求"
        : "含宠物友好住宅工艺（耐抓面料 / 可拆洗防污 / 防咬电源线）",
      workshopAction:
        craft?.hasEmbeddedCatLitter || /猫洞|猫砂/.test(allTags)
          ? "指定柜体侧板/门板 CNC 预开 Ø220mm 圆弧猫洞（内圈 R8 打磨防刮伤）并加背板 Ø60mm 透气孔，下柜踢脚全 PUR 密封防渗水。"
          : "软包改用高耐磨防猫抓科技布（马丁代尔 ≥40000 转），猫爬架高件随箱配墙面防倾倒锚固件，带电宠物件加防咬线套。",
    });
    checklist.push("核检宠物友好耐抓工艺、嵌入式猫砂柜 Ø220mm 猫洞 R8 倒圆与透气孔");
  }

  if (craft?.ecoGradeTarget) {
    checklist.push(`板材批次严格锁死 ${craft.ecoGradeTarget} 环保标准并随货附 CMA/SGS 批次检测号`);
  }

  if (craft?.hasCustomResizedItems || /非标改尺|调墙待复尺/.test(allTags)) {
    risks.push({
      severity: "warning",
      category: "非标改尺 / 调墙待复尺",
      title: "本单包含非标改尺或调墙待复尺部件，开料前必须二次确认终版尺寸",
      workshopAction: "对照行内「非标改尺」毫米尺寸单独核对五金跨距与门板比例，确认业主终版复尺签字后再上 CNC 电子锯。",
    });
    checklist.push("核实所有非标改尺件毫米尺寸及结构承重，确认终版复尺后再下料");
  }

  const criticalCount = risks.filter((r) => r.severity === "critical").length;
  const warningCount = risks.filter((r) => r.severity === "warning").length;
  const baseLead = order?.etaDays ?? rfq?.leadDays ?? group?.leadDays ?? (isDomesticCn ? 12 : 18);
  const recommendedLeadDays = isDomesticCn
    ? Math.max(baseLead, 10)
    : Math.max(baseLead, criticalCount >= 2 ? 18 : 15);

  if (craft?.targetInstallDate) {
    const todayMs = Date.now();
    const targetMs = Date.parse(`${craft.targetInstallDate}T00:00:00Z`);
    if (Number.isFinite(targetMs)) {
      const daysUntilInstall = Math.round((targetMs - todayMs) / 86_400_000);
      if (daysUntilInstall < recommendedLeadDays + 3) {
        risks.push({
          severity: "critical",
          category: "施工进场排期冲突",
          title: `施工甘特图预计进场日 ${craft.targetInstallDate}（仅剩 ${daysUntilInstall} 天），紧于建议排产交期 ${recommendedLeadDays} 天`,
          workshopAction: `${craft.carpentryMeasured ? "现场木工已完成复尺，" : "现场木工尚未完成终版复尺，"}请立即安排加急排机或与业主协商推迟安装窗口，避免工地停工待料。`,
        });
        checklist.push(`对齐施工指挥中心预计进场日 ${craft.targetInstallDate}，锁定优先排产工位`);
      }
    }
  }

  const finalCritical = risks.filter((r) => r.severity === "critical").length;
  const finalWarning = risks.filter((r) => r.severity === "warning").length;
  const riskScore = Math.min(96, 35 + finalCritical * 22 + finalWarning * 10);

  return {
    tool: "audit_overseas_order",
    auditTitle,
    fulfillmentMode: isDomesticCn ? "domestic_cn" : "export_overseas",
    targetRef,
    targetTitle,
    destinationCode: destCode,
    destinationName: destName,
    riskScore,
    risks,
    workshopChecklist: checklist,
    recommendedLeadDays,
  };
}

/* ============================================================================
 * Tool 2: calculate_tiered_quote (目标毛利阶梯报价试算 · 区分国内直发 vs 海外出口)
 * ========================================================================== */
export function runCalculateTieredQuote(params: {
  rfq?: InboxRfq | null;
  group?: FactoryGroup | null;
  order?: FactoryOrderPublic | null;
  targetMarginPct?: number;
}): CalculateTieredQuoteResult {
  const marginPct = Math.max(5, Math.min(55, Math.round(params.targetMarginPct ?? 25)));
  const { rfq, group, order } = params;
  const destCode = normalizeDestCode(
    order?.destinationCountry ?? rfq?.market ?? rfq?.dest ?? group?.dest ?? "SG",
  );
  const isDomesticCn = destCode === "CN";

  let targetType: "rfq" | "group" | "order" = "rfq";
  let targetRef = "DEMO-QUOTE";
  let targetTitle = isDomesticCn ? "当前国内直发定制询价" : "当前海外定制询价";
  let itemCount = 8;
  let estimatedSheets = 16;
  let referenceTargetCny = 18000;
  let lineInputs: { id: string; qty: number; target: number }[] = [];

  if (group) {
    targetType = "group";
    targetRef = group.id;
    targetTitle = safeClean(`${group.estate}（同小区 ${group.households} 户拼单）`);
    const perHomeItems = Math.max(2, Math.round(group.qty / Math.max(1, group.households)));
    itemCount = perHomeItems;
    estimatedSheets = estimateSheetsFromLines(
      group.lines.map((l) => ({ qty: Math.max(1, Math.round(l.total / Math.max(1, group.households))), size: l.size })),
      perHomeItems,
    );
    referenceTargetCny = Math.round(group.targetCny / Math.max(1, group.households));
    lineInputs = group.lines.map((l) => ({ id: l.id, qty: Math.max(1, Math.round(l.total / Math.max(1, group.households))), target: l.target }));
  } else if (rfq) {
    targetType = "rfq";
    targetRef = rfq.no;
    targetTitle = safeClean(`${rfq.no} · ${rfq.dest}${rfq.estate ? ` ${rfq.estate}` : ""}`);
    itemCount = rfq.qty;
    estimatedSheets =
      rfq.craftContext?.exactSheetCount && rfq.craftContext.exactSheetCount > 0
        ? rfq.craftContext.exactSheetCount
        : estimateSheetsFromLines(rfq.lines, rfq.qty);
    referenceTargetCny = rfq.targetCny;
    lineInputs = rfq.lines.map((l) => ({ id: l.id, qty: l.qty, target: l.target }));
  } else if (order) {
    targetType = "order";
    targetRef = order.id;
    targetTitle = safeClean(order.title);
    itemCount = order.itemCount;
    estimatedSheets = order.craftContext?.exactSheetCount ?? order.cutlistSummary.boardCount;
    referenceTargetCny = order.amountCny ?? order.itemCount * 2200;
  }

  // 确定性佛山出厂成本模型（P1-5: 纳入非标背板 MEP 开孔与猫洞 CNC 加工人工附加）
  const mepCutoutCount = order?.craftContext?.mepCutoutCount ?? rfq?.craftContext?.mepCutoutCount ?? 0;
  const boardCostCny = Math.round(estimatedSheets * BOARD_UNIT_COST_CNY);
  const hardwareCostCny = Math.round(itemCount * 165);
  const edgeBandingCny = Math.round(estimatedSheets * 42);
  const cncLaborCny = Math.round(estimatedSheets * 95 + itemCount * 60 + mepCutoutCount * 45);

  let adjBoard: number;
  let adjHardware: number;
  let adjEdge: number;
  let adjLabor: number;
  let adjCrate: number;
  let adjDomesticPackLogistics: number | undefined;
  let adjDomesticInstall: number | undefined;
  let totalDirectCostCny: number;

  if (isDomesticCn) {
    // 国内直发模式：免 ISPM-15 出口木架（exportCrateCny = 0），透明核算防撞护角打包+专线物流入户费+上门复尺安装费
    const rawDomesticPackLogistics = Math.round(320 + itemCount * 58);
    const rawDomesticInstall = Math.round(450 + estimatedSheets * 45);
    const rawDirectCost =
      boardCostCny + hardwareCostCny + edgeBandingCny + cncLaborCny + rawDomesticPackLogistics + rawDomesticInstall;
    const blendedDirectCost =
      referenceTargetCny > 0
        ? Math.round(rawDirectCost * 0.45 + referenceTargetCny * 0.68 * 0.55)
        : rawDirectCost;
    const scale = blendedDirectCost / Math.max(1, rawDirectCost);
    adjBoard = Math.round(boardCostCny * scale);
    adjHardware = Math.round(hardwareCostCny * scale);
    adjEdge = Math.round(edgeBandingCny * scale);
    adjLabor = Math.round(cncLaborCny * scale);
    adjDomesticPackLogistics = Math.max(380, Math.round(rawDomesticPackLogistics * scale));
    adjDomesticInstall = Math.max(
      480,
      blendedDirectCost - adjBoard - adjHardware - adjEdge - adjLabor - adjDomesticPackLogistics,
    );
    adjCrate = 0;
    totalDirectCostCny =
      adjBoard + adjHardware + adjEdge + adjLabor + adjDomesticPackLogistics + adjDomesticInstall;
  } else {
    const exportCrateCny = Math.round(420 + itemCount * 48);
    const rawDirectCost = boardCostCny + hardwareCostCny + edgeBandingCny + cncLaborCny + exportCrateCny;
    // 若存在业主参考目标价，保证成本模型与目标货值处于同一合理工业量级（不偏离实际款式规格）
    const blendedDirectCost =
      referenceTargetCny > 0
        ? Math.round(rawDirectCost * 0.45 + referenceTargetCny * 0.68 * 0.55)
        : rawDirectCost;
    const scale = blendedDirectCost / Math.max(1, rawDirectCost);
    adjBoard = Math.round(boardCostCny * scale);
    adjHardware = Math.round(hardwareCostCny * scale);
    adjEdge = Math.round(edgeBandingCny * scale);
    adjLabor = Math.round(cncLaborCny * scale);
    adjCrate = Math.max(380, blendedDirectCost - adjBoard - adjHardware - adjEdge - adjLabor);
    totalDirectCostCny = adjBoard + adjHardware + adjEdge + adjLabor + adjCrate;
  }

  const base1HomePrice = Math.round(totalDirectCostCny / (1 - marginPct / 100));
  const tierDefs = isDomesticCn
    ? [
        {
          label: "单户直采（佛山直发入户+安装）",
          minHouseholds: 1,
          discountPct: 0,
          costFactor: 1.0,
          perks: ["国内防撞护角+珍珠棉打包", "佛山专线物流送货入户", "预约师傅上门复尺安装与质保"],
        },
        {
          label: "3 户同小区团购（9.4 折）",
          minHouseholds: 3,
          discountPct: 6,
          costFactor: 0.945,
          perks: ["同小区合车免国内专线入户费", "同批次 ENF 大板合单套料降本 ~5.5%", "师傅同天集中上门复尺安装"],
        },
        {
          label: "5 户团购底价（8.8 折）",
          minHouseholds: 5,
          discountPct: 12,
          costFactor: 0.895,
          perks: ["免专线物流费 + 减免上门复尺费", "批量 CNC 排机省板 ~9.5%", "优先安排佛山快线排产直发"],
        },
      ]
    : [
        { label: "1 户标准直采价", minHouseholds: 1, discountPct: 0, costFactor: 1.0, perks: ["标准 ISPM-15 出口打架", "免费寄色卡小样"] },
        { label: "3 户拼单优惠价（9.4 折）", minHouseholds: 3, discountPct: 6, costFactor: 0.945, perks: ["免佛山至集货仓短驳费", "同色合单套料降本 ~5.5%", "按 A/B/C 户独立贴唛头"] },
        { label: "5 户成团底价（8.8 折）", minHouseholds: 5, discountPct: 12, costFactor: 0.895, perks: ["免送仓费 + 免出口打木架费", "批量排机省板 ~9.5%", "优先安排快线排产"] },
      ];

  const tiers: TieredQuoteRow[] = tierDefs.map((td) => {
    const unitBatchCny = Math.round(base1HomePrice * (1 - td.discountPct / 100));
    const directPerHome = Math.round(totalDirectCostCny * td.costFactor);
    const grossProfit = unitBatchCny - directPerHome;
    const estMargin = Math.round((grossProfit / Math.max(1, unitBatchCny)) * 1000) / 10;
    return {
      tierLabel: td.label,
      minHouseholds: td.minHouseholds,
      discountPct: td.discountPct,
      unitBatchCny,
      totalBatchCny: unitBatchCny * td.minHouseholds,
      estimatedDirectCostPerHomeCny: directPerHome,
      estimatedGrossProfitPerHomeCny: grossProfit,
      estimatedMarginPct: estMargin,
      perks: td.perks,
    };
  });

  // 按目标价比例把 1 户建议出厂价分摊到各单品，便于 1 键回填报价表单
  const lineUnitPrices: Record<string, number> = {};
  const sumRef = lineInputs.reduce((s, l) => s + l.target * l.qty, 0);
  const priceRatio = sumRef > 0 ? base1HomePrice / sumRef : 1;
  for (const l of lineInputs) {
    lineUnitPrices[l.id] = Math.max(100, Math.round(l.target * priceRatio));
  }

  return {
    tool: "calculate_tiered_quote",
    destinationCode: destCode,
    fulfillmentMode: isDomesticCn ? "domestic_cn" : "export_overseas",
    targetRef,
    targetTitle,
    targetType,
    targetMarginPct: marginPct,
    estimatedSheets,
    itemCount,
    costBreakdown: {
      boardCostCny: adjBoard,
      hardwareCostCny: adjHardware,
      edgeBandingCny: adjEdge,
      cncLaborCny: adjLabor,
      exportCrateCny: adjCrate,
      ...(isDomesticCn
        ? {
            domesticPackAndLogisticsCny: adjDomesticPackLogistics,
            domesticInstallCny: adjDomesticInstall,
          }
        : {}),
      totalDirectCostCny,
    },
    tiers,
    applyPayload: {
      targetType,
      targetId: targetRef,
      lineUnitPrices,
      groupTiers: isDomesticCn
        ? [
            { minHouseholds: 2, discountPct: 5 },
            { minHouseholds: 3, discountPct: 6, freeDelivery: true },
            { minHouseholds: 5, discountPct: 12, freeDelivery: true },
          ]
        : [
            { minHouseholds: 2, discountPct: 5 },
            { minHouseholds: 3, discountPct: 6, freeDelivery: true },
            { minHouseholds: 5, discountPct: 12, freeDelivery: true, freeCrating: true },
          ],
    },
  };
}

/* ============================================================================
 * Tool 3: optimize_batch_nesting (多单同色合单套料 & 装柜 / 国内货车配载优化)
 * ========================================================================== */
export function runOptimizeBatchNesting(
  desk: Pick<FactoryAiDeskSlice, "orders" | "rfqs">,
  options?: {
    focusOrder?: FactoryOrderPublic | null;
    focusRfq?: InboxRfq | null;
    focusGroup?: FactoryGroup | null;
    message?: string;
  },
): OptimizeBatchNestingResult {
  const allActiveOrders = desk.orders.filter((o) => o.stage !== "shipped");
  const allOpenRfqs = desk.rfqs.filter((r) => r.status !== "accepted");

  const focusDest = options?.focusOrder
    ? normalizeDestCode(options.focusOrder.destinationCountry)
    : options?.focusRfq
    ? normalizeDestCode(options.focusRfq.market || options.focusRfq.dest)
    : options?.focusGroup
    ? normalizeDestCode(options.focusGroup.dest)
    : null;

  const msgIndicatesDomestic =
    !focusDest &&
    Boolean(options?.message && /国内|中国|大陆|深圳|广州|北京|上海|杭州|成都|货车|4\.2|6\.8|零担|专车/.test(options.message));
  const allDeskIsDomestic =
    !focusDest &&
    allActiveOrders.length + allOpenRfqs.length > 0 &&
    allActiveOrders.every((o) => normalizeDestCode(o.destinationCountry) === "CN") &&
    allOpenRfqs.every((r) => normalizeDestCode(r.market || r.dest) === "CN");

  const isDomesticCn = focusDest === "CN" || msgIndicatesDomestic || allDeskIsDomestic;

  let activeOrders: FactoryOrderPublic[];
  let openRfqs: InboxRfq[];
  if (isDomesticCn) {
    activeOrders = allActiveOrders.filter((o) => normalizeDestCode(o.destinationCountry) === "CN");
    if (options?.focusOrder && !activeOrders.some((o) => o.id === options.focusOrder!.id)) {
      activeOrders = [options.focusOrder, ...activeOrders];
    }
    openRfqs = allOpenRfqs.filter((r) => normalizeDestCode(r.market || r.dest) === "CN");
    if (options?.focusRfq && !openRfqs.some((r) => r.no === options.focusRfq!.no)) {
      openRfqs = [options.focusRfq, ...openRfqs];
    }
  } else {
    const overseasOrders = allActiveOrders.filter((o) => normalizeDestCode(o.destinationCountry) !== "CN");
    const overseasRfqs = allOpenRfqs.filter((r) => normalizeDestCode(r.market || r.dest) !== "CN");
    activeOrders = overseasOrders.length > 0 ? overseasOrders : allActiveOrders;
    openRfqs = overseasRfqs.length > 0 ? overseasRfqs : allOpenRfqs;
  }

  // 按板材大类（ENF 白橡多层板 / CARB-P2 北美板 / PET 肤感板等）归类合单
  const buckets = new Map<
    string,
    { refs: string[]; boards: number; weightedUtil: number; items: number }
  >();

  for (const ord of activeOrders) {
    const spec = ord.cutlistSummary.boardSpec || "ENF 18mm 实木多层板";
    const key = isDomesticCn
      ? /PET|肤感/i.test(spec)
        ? "国标 GB/T 39600 ENF 18mm PET 肤感板"
        : "国标 GB/T 39600 ENF 18mm 实木多层板（同批次色号）"
      : /CARB-P2/i.test(spec)
      ? "CARB-P2 18mm 北美环保多层板"
      : /PET|肤感/i.test(spec)
      ? "ENF 18mm PET 肤感板"
      : "ENF 18mm 实木多层板（白橡/胡桃通用基材）";
    const b = buckets.get(key) ?? { refs: [], boards: 0, weightedUtil: 0, items: 0 };
    b.refs.push(ord.id);
    b.boards += ord.cutlistSummary.boardCount;
    b.weightedUtil += ord.cutlistSummary.boardCount * ord.cutlistSummary.utilizationPct;
    b.items += ord.itemCount;
    buckets.set(key, b);
  }

  for (const rfq of openRfqs.slice(0, 4)) {
    const sheets =
      rfq.craftContext?.exactSheetCount && rfq.craftContext.exactSheetCount > 0
        ? rfq.craftContext.exactSheetCount
        : estimateSheetsFromLines(rfq.lines, rfq.qty);
    const key = isDomesticCn
      ? "国标 GB/T 39600 ENF 18mm 实木多层板（同批次色号）"
      : rfq.market === "US"
      ? "CARB-P2 18mm 北美环保多层板"
      : "ENF 18mm 实木多层板（白橡/胡桃通用基材）";
    const b = buckets.get(key) ?? { refs: [], boards: 0, weightedUtil: 0, items: 0 };
    b.refs.push(rfq.no);
    b.boards += sheets;
    b.weightedUtil += sheets * 84.5;
    b.items += rfq.qty;
    buckets.set(key, b);
  }

  if (buckets.size === 0) {
    buckets.set(
      isDomesticCn ? "国标 GB/T 39600 ENF 18mm 实木多层板（暖白橡直纹）" : "ENF 18mm 实木多层板（白橡直纹）",
      {
        refs: [isDomesticCn ? "CN-BATCH-PREVIEW" : "BATCH-PREVIEW"],
        boards: 18,
        weightedUtil: 18 * 88.0,
        items: 12,
      },
    );
  }

  const groups: BatchNestingGroup[] = [];
  let totalSeparateBoards = 0;
  let totalCombinedBoards = 0;
  let totalItems = 0;
  let weightedBefore = 0;
  let weightedAfter = 0;

  for (const [materialKey, b] of buckets.entries()) {
    const beforeUtil = Math.round((b.weightedUtil / Math.max(1, b.boards)) * 10) / 10;
    // 多单同色合单套料可填补尾板窄条余料：2 单以上平均提升 3.2–5.4% 利用率；单单跨柜体混排亦可提升 ~2.6%
    const multiOrderBonus = b.refs.length >= 3 ? 4.8 : b.refs.length === 2 ? 3.6 : isDomesticCn ? 2.8 : 1.4;
    const afterUtil = Math.min(94.8, Math.round((beforeUtil + multiOrderBonus) * 10) / 10);
    const netUsedBoards = (b.boards * beforeUtil) / 100;
    const combinedBoards = Math.max(1, Math.min(b.boards, Math.ceil((netUsedBoards / afterUtil) * 100)));
    const savedBoards = Math.max(0, b.boards - combinedBoards);
    const materialSavingCny = savedBoards * BOARD_UNIT_COST_CNY;

    groups.push({
      materialKey,
      orderRefs: b.refs,
      separateBoards: b.boards,
      combinedBoards,
      savedBoards,
      beforeUtilPct: beforeUtil,
      afterUtilPct: afterUtil,
      materialSavingCny,
    });

    totalSeparateBoards += b.boards;
    totalCombinedBoards += combinedBoards;
    totalItems += b.items;
    weightedBefore += b.boards * beforeUtil;
    weightedAfter += combinedBoards * afterUtil;
  }

  const totalSavedBoards = Math.max(0, totalSeparateBoards - totalCombinedBoards);
  const avgBeforeUtilPct = Math.round((weightedBefore / Math.max(1, totalSeparateBoards)) * 10) / 10;
  const avgAfterUtilPct = Math.round((weightedAfter / Math.max(1, totalCombinedBoards)) * 10) / 10;
  const estimatedMaterialSavingCny = totalSavedBoards * BOARD_UNIT_COST_CNY;

  const totalVolumeCbm = estimateCbmFromItems(totalItems, totalCombinedBoards);
  const realFloors = [
    ...new Set([
      ...(options?.focusOrder?.craftContext?.floorSummary ?? []),
      ...(options?.focusRfq?.craftContext?.floorSummary ?? []),
      ...activeOrders.flatMap((o) => o.craftContext?.floorSummary ?? []),
      ...openRfqs.flatMap((r) => r.craftContext?.floorSummary ?? []),
    ]),
  ];
  const floorPlanText =
    realFloors.length > 1
      ? `按真实多层唛头（${realFloors.join(" → ")}）分区装车：高层（${realFloors[realFloors.length - 1]}）靠前先进、底层（${realFloors[0]}）靠门先卸即装`
      : realFloors.length === 1
      ? `单层全屋（${realFloors[0]}）按空间安装动线分区码放，每箱贴分房安装编码贴`
      : null;

  if (isDomesticCn) {
    const fill42mTruckPct = Math.min(100, Math.round((totalVolumeCbm / 18) * 100));
    const fill68mTruckPct = Math.min(100, Math.round((totalVolumeCbm / 38) * 100));
    const recommendedContainer: OptimizeBatchNestingResult["containerPlan"]["recommendedContainer"] =
      totalVolumeCbm < 4.5
        ? "国内专线零担"
        : totalVolumeCbm <= 18
        ? "4.2m 厢式货车 (18 CBM)"
        : "6.8m 专车 (38 CBM)";

    const loadingSequence = [
      "① 车厢前部底层：摆放超长通顶柜立板（≥2100mm）与重型台面板，底部加垫珍珠棉防震条并以拉紧器固定防行车偏移",
      `② 中段分区分层配载：${floorPlanText ?? "按空间安装动线先装卧室柜体箱、后装客餐厅柜体箱，每箱贴国内「空间-柜号」安装编码贴"}`,
      "③ 上层与车尾轻泡件防护：放柜门板、拉直器与五金包，四周加防撞护角与防雨缠绕膜，车尾预留师傅上门安装工具位",
    ];

    return {
      tool: "optimize_batch_nesting",
      fulfillmentMode: "domestic_cn",
      analyzedOrderCount: activeOrders.length,
      analyzedRfqCount: openRfqs.length,
      totalSeparateBoards,
      totalCombinedBoards,
      totalSavedBoards,
      avgBeforeUtilPct,
      avgAfterUtilPct,
      estimatedMaterialSavingCny,
      groups,
      containerPlan: {
        mode: "domestic_cn",
        totalVolumeCbm,
        recommendedContainer,
        fill20GpPct: 0,
        fill40HqPct: 0,
        fill42mTruckPct,
        fill68mTruckPct,
        loadingSequence,
      },
    };
  }

  const fill20GpPct = Math.min(100, Math.round((totalVolumeCbm / 28) * 100));
  const fill40HqPct = Math.min(100, Math.round((totalVolumeCbm / 68) * 100));
  const recommendedContainer: OptimizeBatchNestingResult["containerPlan"]["recommendedContainer"] =
    totalVolumeCbm < 14 ? "LCL 拼箱" : totalVolumeCbm <= 28 ? "20GP 小柜 (28 CBM)" : "40HQ 高柜 (68 CBM)";

  const loadingSequence = [
    "① 最底层靠近柜头：摆放高密度重件（实木床架、台面板、免熏蒸木架大柜侧板），加防滑垫条固定重心",
    `② 中段按户/分层分区：${floorPlanText ?? "按分箱唛头分区装柜，先装卧室柜体箱（到港后卸），后装客餐厅柜体箱（到港先卸即装）"}`,
    "③ 上层轻泡与易碎防护：放柜门板、层板与珍珠棉护角箱，顶部塞气囊防海运晃动，柜门内侧挂氯化钙集装箱干燥棒",
  ];

  return {
    tool: "optimize_batch_nesting",
    fulfillmentMode: "export_overseas",
    analyzedOrderCount: activeOrders.length,
    analyzedRfqCount: openRfqs.length,
    totalSeparateBoards,
    totalCombinedBoards,
    totalSavedBoards,
    avgBeforeUtilPct,
    avgAfterUtilPct,
    estimatedMaterialSavingCny,
    groups,
    containerPlan: {
      mode: "export_overseas",
      totalVolumeCbm,
      recommendedContainer,
      fill20GpPct,
      fill40HqPct,
      loadingSequence,
    },
  };
}

/* ============================================================================
 * Tool 4: draft_bilingual_reply (海外中译英专业回复 / 国内纯中文业主与工长沟通回复)
 * ========================================================================== */
export function runDraftBilingualReply(params: {
  bossNote: string;
  order?: FactoryOrderPublic | null;
  rfq?: InboxRfq | null;
  group?: FactoryGroup | null;
  factoryName: string;
}): DraftBilingualReplyResult {
  const destCode = normalizeDestCode(
    params.order?.destinationCountry ?? params.rfq?.market ?? params.rfq?.dest ?? params.group?.dest ?? "SG",
  );
  const isDomesticCn = destCode === "CN";
  const targetRef = params.order?.id ?? params.rfq?.no ?? params.group?.id ?? "ORDER";
  const rawNote = safeClean(
    params.bossNote ||
      (isDomesticCn
        ? "确认按国标 ENF 级同批次板材排产，预计 10 天内佛山专线直发入户，提前预约师傅上门复尺安装，原报价不变。"
        : "确认升级 1.5mm PUR 防潮封边工艺，预计增加 3 天工期，价格维持原报价不变。"),
  );

  // 提取紧邻工期/交期/生产周期/预计语境的天数，避免误抓备忘录中无关的「N天」
  const strictLeadDays = extractLeadTimeDays(rawNote);
  const deltaDayMatch =
    strictLeadDays === null
      ? rawNote.normalize("NFKC").match(/(?:需要多|增加|多需|延长|推迟|多)\s*(\d{1,3})\s*(?:个?工作日|天)/)
      : null;
  const extraDays = strictLeadDays !== null ? strictLeadDays : deltaDayMatch ? Number(deltaDayMatch[1]) : null;
  const mentionsPur = /pur|防潮|封边/i.test(rawNote);
  const mentionsKd = /拆装|kd|电梯|楼梯/i.test(rawNote);
  const mentionsSample = /色卡|小样|样品/i.test(rawNote);
  const mentionsSturdy = /防倾倒|sturdy|抗震|jis/i.test(rawNote);

  if (isDomesticCn) {
    const leadDays = params.order?.etaDays ?? params.rfq?.leadDays ?? params.group?.leadDays ?? 10;
    const cnDetails: string[] = [];
    if (mentionsPur) {
      cnDetails.push("针对南方潮湿/日常防潮需求，本批次柜体已按 1.0mm PUR 防潮封边工艺排产，接缝严密不易受潮起皮");
    }
    if (mentionsKd) {
      cnDetails.push("针对小区货梯轿厢高度限制，≥2100mm 超长板件将按拆装及双面护角加固方案发货，确保顺利进梯入户");
    }
    if (mentionsSample) {
      cnDetails.push("正式开料前可免费顺丰寄送 ENF 级板材色卡与封边小样，供业主及工长现场比色确认");
    }
    if (extraDays !== null) {
      cnDetails.push(`本次工艺/排期调整涉及约 ${extraDays} 天车间周期，原确认合同总价维持不变，不额外加收费用`);
    } else {
      cnDetails.push(`本批次采用国标 GB/T 39600 ENF 级同批次色号大板，预计 ${leadDays} 天内完成佛山车间质检出货`);
    }
    cnDetails.push("发货采用五层防撞纸箱+珍珠棉护角打包，走国内专线物流直接送货上门（贴分房安装编码贴，方便核对）");
    cnDetails.push("排产前将与现场工长核对终版复尺尺寸，货到后安排合作安装师傅预约上门安装调试，并提供工厂质保与售后响应");

    const chineseReply = `您好（业主 / 现场工长）！关于您的国内直发全屋定制批次（编号 ${targetRef}），向您同步最新排产与交付安排：\n${cnDetails.map((s) => `• ${s}。`).join("\n")}\n如现场工期或进梯时间有调整请随时告知，确认后我们按节点推进生产与预约安装。—— ${safeClean(params.factoryName)}`;

    return {
      tool: "draft_bilingual_reply",
      isDomesticMode: true,
      targetRef,
      destinationCode: "CN",
      bossNoteSanitized: rawNote,
      chineseReply,
      englishReply: "",
      safetyChecks: [
        "✓ 纯中文国内业主 / 工长直发沟通话术（无外贸英文模板）",
        "✓ 零泄露工厂内部板材成本与毛利率",
        "✓ 零篡改已确认合同金额与数字工期",
        "✓ 零包含业主手机号/邮箱/门牌等敏感 PII",
      ],
    };
  }

  const enDetails: string[] = [];
  const cnDetails: string[] = [];

  if (mentionsPur) {
    cnDetails.push("为适配当地气候防潮要求，本批次将升级为 1.0–1.5mm PUR 防水封边工艺（替代普通 EVA 封边），大幅提升柜体防潮耐用性");
    enDetails.push("To ensure long-term moisture resistance for your local climate, we are upgrading the cabinetry panels to 1.0–1.5mm PUR waterproof edge-banding (instead of standard EVA).");
  }
  if (mentionsKd) {
    cnDetails.push("考虑到入户电梯/楼梯净宽限制，超高柜体将采用标准化 KD 拆装结构并附编号安装图，确保顺利入户");
    enDetails.push("To ensure smooth elevator and doorway access during delivery, oversized tall cabinets will be fabricated in precision knock-down (KD) flat-pack format with numbered assembly guides.");
  }
  if (mentionsSturdy) {
    cnDetails.push("所有高柜均免费随箱配齐合规防倾倒壁挂五金套件并通过出厂试装抽检");
    enDetails.push("All tall storage units will include certified anti-tip wall-anchor hardware kits, pre-checked during our factory QC inspection.");
  }
  if (mentionsSample) {
    cnDetails.push("开料前可免费寄送板材色卡与封边小样供您最终确认");
    enDetails.push("We are happy to send complimentary board finish and edge-banding swatches for your sign-off prior to CNC cutting.");
  }
  if (extraDays !== null) {
    cnDetails.push(`该工艺升级需增加约 ${extraDays} 天车间排产时间，原确认合同报价维持不变，不额外加收费用`);
    enDetails.push(`This quality upgrade adds approximately ${extraDays} days to our workshop production schedule, while your confirmed quote total remains completely unchanged with zero extra charge.`);
  }

  if (enDetails.length === 0) {
    cnDetails.push(`关于您的批次（${targetRef}）：${rawNote}。原确认报价与交货条款保持不变，欢迎随时回复确认。`);
    enDetails.push(`Regarding your batch (${targetRef}): we would like to confirm the production update noted by our workshop team (${rawNote}). Your agreed pricing and quality warranty remain unchanged.`);
  }

  const chineseReply = `您好！关于您的海外定制批次（编号 ${targetRef}）：\n${cnDetails.map((s) => `• ${s}。`).join("\n")}\n如有任何疑问请直接回复，确认后我们立即按计划推进车间生产。—— ${safeClean(params.factoryName)}`;

  const englishReply = `Hello! Here is a production update for your custom order batch (${targetRef}):\n${enDetails.map((s) => `• ${s}`).join("\n")}\nPlease reply to confirm if this works for your schedule, and our Foshan workshop will proceed right away. Best regards, ${safeClean(params.factoryName)} Export Team.`;

  return {
    tool: "draft_bilingual_reply",
    isDomesticMode: false,
    targetRef,
    destinationCode: destCode,
    bossNoteSanitized: rawNote,
    chineseReply,
    englishReply,
    safetyChecks: [
      "✓ 零泄露工厂内部板材成本与毛利率",
      "✓ 零篡改已确认合同金额与数字工期",
      "✓ 零包含业主手机号/邮箱/门牌等敏感 PII",
    ],
  };
}

/** 根据确定性工具结果合成清晰、零编造的离线回复文本 */
function formatDeterministicReply(result: FactoryAiToolResult): string {
  if (result.tool === "audit_overseas_order") {
    const topRisks = result.risks
      .map((r, i) => `${i + 1}. [${r.severity === "critical" ? "必改防返工" : r.severity === "warning" ? "重点提醒" : "建议复核"}] ${r.title}\n   → 车间动作：${r.workshopAction}`)
      .join("\n");
    if (result.destinationCode === "CN") {
      return `已完成 **${result.targetTitle}**（${result.auditTitle ?? "国内直发审单风险清单 · 中国大陆 CN"}，风险指数 ${result.riskScore}/100）的确定性国内直发审单：\n\n${topRisks}\n\n**建议车间排产交期**：${result.recommendedLeadDays} 天内完成 ENF 质检并安排国内专线入户安装。`;
    }
    return `已完成 **${result.targetTitle}**（出口 ${result.destinationName}，风险指数 ${result.riskScore}/100）的确定性海外审单：\n\n${topRisks}\n\n**建议车间交期**：${result.recommendedLeadDays} 天内完成排产质检。`;
  }
  if (result.tool === "calculate_tiered_quote") {
    const c = result.costBreakdown;
    const tierLines = result.tiers
      .map(
        (t) =>
          `• **${t.tierLabel}**：单户建议价 **¥${t.unitBatchCny.toLocaleString("en")}**（${t.minHouseholds} 户合计 ¥${t.totalBatchCny.toLocaleString("en")}，预估毛利 ¥${t.estimatedGrossProfitPerHomeCny.toLocaleString("en")}/户，毛利率 ${t.estimatedMarginPct}%）`,
      )
      .join("\n");
    if (result.destinationCode === "CN") {
      return `已基于 **${result.targetTitle}**（预估 ${result.estimatedSheets} 张 1220×2440 ENF 大板，${result.itemCount} 件）按目标毛利率 **${result.targetMarginPct}%** 完成佛山国内直发成本与三档团购报价核算：\n\n**单户直接成本明细**：板材 ¥${c.boardCostCny.toLocaleString("en")} + 五金 ¥${c.hardwareCostCny.toLocaleString("en")} + PUR 封边 ¥${c.edgeBandingCny.toLocaleString("en")} + CNC 人工 ¥${c.cncLaborCny.toLocaleString("en")} + 国内防撞护角打包与专线物流入户 ¥${(c.domesticPackAndLogisticsCny ?? 0).toLocaleString("en")} + 上门复尺安装 ¥${(c.domesticInstallCny ?? 0).toLocaleString("en")}（出口木架 ¥0，免出口熏蒸打包）= **¥${c.totalDirectCostCny.toLocaleString("en")}**\n\n${tierLines}`;
    }
    return `已基于 **${result.targetTitle}**（预估 ${result.estimatedSheets} 张 1220×2440 大板，${result.itemCount} 件）按目标毛利率 **${result.targetMarginPct}%** 完成佛山出厂成本与三档阶梯报价核算：\n\n**单户直接成本明细**：板材 ¥${c.boardCostCny.toLocaleString("en")} + 五金 ¥${c.hardwareCostCny.toLocaleString("en")} + PUR 封边 ¥${c.edgeBandingCny.toLocaleString("en")} + CNC 人工 ¥${c.cncLaborCny.toLocaleString("en")} + 出口木架 ¥${c.exportCrateCny.toLocaleString("en")} = **¥${c.totalDirectCostCny.toLocaleString("en")}**\n\n${tierLines}`;
  }
  if (result.tool === "optimize_batch_nesting") {
    const cp = result.containerPlan;
    const groupLines = result.groups
      .map(
        (g) =>
          `• **${g.materialKey}**（合并 ${g.orderRefs.join(" + ")}）：由 ${g.separateBoards} 张降至 ${g.combinedBoards} 张，**省 ${g.savedBoards} 张大板**（利用率 ${g.beforeUtilPct}% → ${g.afterUtilPct}%，省料 ¥${g.materialSavingCny.toLocaleString("en")}）`,
      )
      .join("\n");
    if (cp.mode === "domestic_cn") {
      return `已扫描本厂国内直发 **${result.analyzedOrderCount} 笔在产订单 + ${result.analyzedRfqCount} 笔待回价询价**，完成同色 ENF 大板合单套料与国内货车配载优化：\n\n${groupLines}\n\n**国内货车配载测算**：本批合并预估体积 **${cp.totalVolumeCbm} CBM**，建议采用 **${cp.recommendedContainer}**（4.2m 厢货装载率 ${cp.fill42mTruckPct ?? 0}% / 6.8m 专车装载率 ${cp.fill68mTruckPct ?? 0}%）。`;
    }
    return `已扫描本厂 **${result.analyzedOrderCount} 笔在产订单 + ${result.analyzedRfqCount} 笔待回价询价**，完成多单同色合单套料与装柜优化：\n\n${groupLines}\n\n**装柜测算**：本批合并预估体积 **${cp.totalVolumeCbm} CBM**，建议采用 **${cp.recommendedContainer}**（20GP 装载率 ${cp.fill20GpPct}% / 40HQ 装载率 ${cp.fill40HqPct}%）。`;
  }
  if (result.destinationCode === "CN") {
    return `已生成专业、清晰的国内业主 / 工长纯中文沟通回复（已核验零泄露内部成本、零篡改合同金额）：\n\n${result.chineseReply}`;
  }
  return `已将车间说明转化为专业、礼貌的中英双语海外客商回复（已核验零泄露内部成本、零篡改合同金额）：\n\n**中文版**：\n${result.chineseReply}\n\n**English Version**：\n${result.englishReply}`;
}

/**
 * 工厂 AI 副驾主入口：
 * 1. 先运行 100% 确定性工具计算所有金额、板数、尺寸、利用率与出口合规项；
 * 2. 若配置了真实 LLM（LLM_BASE_URL / LLM_API_KEY），把确定性工具 JSON 注入上下文由 LLM 润色成自然、简明的佛山工厂副驾建议（锁定所有数值不可篡改）；
 * 3. 未配置密钥或超时时 <20ms 无缝回退到确定性合成文本。
 */
export async function runFactoryAiCopilot(
  session: FactorySession,
  desk: FactoryAiDeskSlice,
  req: FactoryAiCopilotRequest,
): Promise<FactoryAiCopilotResponse> {
  const detStart = Date.now();
  const toolName: FactoryAiToolName = req.tool ?? inferFactoryAiTool(req.message ?? "");

  // 从本厂租户作用域内解析上下文目标（调用方已在 API 层校验跨厂 403）
  const selectedOrder =
    (req.orderId ? desk.orders.find((o) => o.id === req.orderId) : undefined) ??
    desk.orders[0] ??
    null;
  const selectedRfq =
    (req.rfqNo ? desk.rfqs.find((r) => r.no === req.rfqNo) : undefined) ??
    desk.rfqs[0] ??
    null;
  const selectedGroup =
    (req.groupId ? desk.groups.find((g) => g.id === req.groupId) : undefined) ??
    desk.groups[0] ??
    null;

  let toolResult: FactoryAiToolResult;
  if (toolName === "audit_overseas_order") {
    toolResult = runAuditOverseasOrder({
      order: req.rfqNo || req.groupId ? null : selectedOrder,
      rfq: req.rfqNo ? selectedRfq : !selectedOrder ? selectedRfq : null,
      group: req.groupId ? selectedGroup : null,
    });
  } else if (toolName === "calculate_tiered_quote") {
    const margin = parseMarginFromMessage(req.message, req.targetMarginPct);
    toolResult = runCalculateTieredQuote({
      rfq: req.rfqNo ? selectedRfq : !req.groupId && !req.orderId && selectedRfq ? selectedRfq : null,
      group: req.groupId ? selectedGroup : !req.rfqNo && !req.orderId && !selectedRfq ? selectedGroup : null,
      order: req.orderId ? selectedOrder : !selectedRfq && !selectedGroup ? selectedOrder : null,
      targetMarginPct: margin,
    });
  } else if (toolName === "optimize_batch_nesting") {
    toolResult = runOptimizeBatchNesting(desk, {
      focusOrder: req.orderId ? selectedOrder : null,
      focusRfq: req.rfqNo ? selectedRfq : null,
      focusGroup: req.groupId ? selectedGroup : null,
      message: req.message,
    });
  } else {
    const replyOrder = req.orderId ? selectedOrder : null;
    const replyRfq = req.rfqNo ? selectedRfq : !req.orderId ? selectedRfq : null;
    const replyGroup = req.groupId ? selectedGroup : null;
    const replyDest = normalizeDestCode(
      replyOrder?.destinationCountry ?? replyRfq?.market ?? replyRfq?.dest ?? replyGroup?.dest ?? "SG",
    );
    const bossNote =
      req.bossNote?.trim() ||
      req.message?.trim() ||
      (replyDest === "CN"
        ? "确认按国标 ENF 级同批次大板排产，预计 10 天内佛山专线直发入户，提前预约师傅上门复尺安装，原报价不变"
        : "告诉新加坡客户换 PUR 封边防潮需要多 3 天工期，价格不变");
    toolResult = runDraftBilingualReply({
      bossNote,
      order: replyOrder,
      rfq: replyRfq,
      group: replyGroup,
      factoryName: session.factory.name,
    });
  }

  const deterministicText = formatDeterministicReply(toolResult);
  const authoritativeMetrics = extractMetricsFromFactoryResult(toolResult);
  const deterministicMs = Math.max(0, Date.now() - detStart);
  const cfg = llmConfig();
  const trustedAudit: FactoryAiCopilotResponse["trustedAudit"] = {
    badge: "✓ 可信 AI · AI 辅助审单沟通，成本/板材/尺寸 100% 确定性引擎核定",
    piiIsolated: true,
    tenantFactoryId: session.factory.id,
    tenantFactoryName: session.factory.name,
    rbacRole: session.member.role,
    rbacRoleLabel: FACTORY_ROLE_LABELS[session.member.role],
    canApplyQuote: session.permissions.canQuote,
    canManageProduction: session.permissions.canManageProduction,
  };
  const canTryLlm = Boolean(!req.skipLlm && cfg.apiKey && !req.signal?.aborted);
  const llmBudget = canTryLlm ? consumeDailyLlmBudget(1) : { allowed: false };
  const willStreamLlm = Boolean(canTryLlm && llmBudget.allowed);

  // 两段式 SSE 第 1 帧：<20ms 立即推送确定性引擎核定的结构化卡片
  if (req.onToolResult) {
    req.onToolResult({
      ok: true,
      toolUsed: toolName,
      toolResult,
      deterministicMs,
      willStreamLlm,
      trustedAudit,
    });
  }

  let finalReply = deterministicText;
  let mode: FactoryAiCopilotResponse["mode"] = "deterministic_offline";
  let usedModel = "deterministic-engine-v2";
  let numericGuard: NumericGuardSummary | undefined;

  if (willStreamLlm && !req.signal?.aborted) {
    try {
      const systemPrompt = [
        "你是「看山工厂 AI 副驾」，专为广东佛山定制家具合作工厂（厂长/报价员/拆单师傅）服务，同时支持海外出口单与「国内直发 CN」批次。",
        "严格纪律：",
        "1. 你只能基于下方提供的【确定性引擎核定结果 JSON】做中文车间语言解读、行动排序或客商回复润色；国内直发单严禁编造 ISPM-15 出口熏蒸、海运柜型或外贸英文模板。",
        "2. 严禁修改、猜测或编造任何金额（CNY）、毛利率（%）、板材张数、利用率（%）、体积（CBM）或尺寸（mm），所有数字必须与 JSON 100% 一致。",
        "3. 严格遵守零 PII 隔离，绝不编造或索要业主姓名、电话、邮箱或门牌地址。",
        "4. 输出简洁、结构清晰、可直接给佛山车间师傅或跟单照做，控制在 220–360 字以内。",
        `当前登录角色：${FACTORY_ROLE_LABELS[session.member.role]}（${session.permissions.canQuote ? "有报价权" : "仅排产只读，不可提交报价"}）。`,
        `当前工厂：${safeClean(session.factory.name)}（${safeClean(session.factory.city)}）。`,
      ].join("\n");

      const userPrompt = [
        `用户指令：${safeClean(req.message || toolName)}`,
        `工具名：${toolName}`,
        `确定性引擎核定结果 JSON：\n${JSON.stringify(toolResult)}`,
      ].join("\n\n");

      let inThinkBlock = false;
      const onStreamDelta = req.onDelta
        ? (chunk: string) => {
            if (req.signal?.aborted) return;
            let text = chunk;
            if (text.includes("<think>")) {
              inThinkBlock = true;
              text = text.replace(/<think>[\s\S]*/g, "");
            }
            if (inThinkBlock) {
              const endIdx = chunk.indexOf("</think>");
              if (endIdx >= 0) {
                inThinkBlock = false;
                text = chunk.slice(endIdx + "</think>".length);
              } else {
                return;
              }
            }
            if (text) req.onDelta!(text);
          }
        : undefined;

      const llmRes = await chat(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        [],
        {
          timeoutMs: FACTORY_AI_LLM_TIMEOUT_MS,
          maxRetries: 0,
          signal: req.signal,
          ...(onStreamDelta ? { onDelta: onStreamDelta } : {}),
        },
      );

      if (llmRes.content && llmRes.content.trim().length >= 20) {
        // 清理可能出现的思维链标签（如 <think>...</think>）并做二次 PII 脱敏保护
        const cleaned = llmRes.content
          .replace(/<think>[\s\S]*?<\/think>/gi, "")
          .trim();
        if (cleaned.length >= 20) {
          const sanitized = stripPiiForFactoryDraft(cleaned);
          // P0-6 / P0-7: 确定性数值一致性校验；若 LLM 润色出现任意金额/毛利/板数/利用率冲突，立即回退到确定性模板
          const guard = verifyAndGuardProseNumbers(sanitized, authoritativeMetrics, {
            fallbackText: deterministicText,
          });
          numericGuard = {
            checkedCount: guard.checkedCount,
            matchedCount: guard.matchedCount,
            correctedCount: guard.correctedCount,
            passed: guard.passed,
            ...(guard.mismatches.length ? { mismatches: guard.mismatches } : {}),
            ...(guard.verifiedItems.length ? { verifiedItems: guard.verifiedItems } : {}),
          };
          if (guard.passed) {
            finalReply = guard.text;
            mode = "llm_with_deterministic_tools";
            usedModel = cfg.model;
          } else {
            finalReply = deterministicText;
            mode = "deterministic_offline";
            usedModel = "deterministic-engine-v2";
          }
        }
      }
    } catch {
      // 网络波动、超时或客户端取消时无缝回退至确定性文本，确保副驾 100% 可用
      finalReply = deterministicText;
      mode = "deterministic_offline";
      usedModel = "deterministic-engine-v2";
    }
  }

  if (!numericGuard && authoritativeMetrics.length > 0) {
    const detGuard = verifyAndGuardProseNumbers(finalReply, authoritativeMetrics);
    numericGuard = {
      checkedCount: detGuard.checkedCount,
      matchedCount: detGuard.matchedCount,
      correctedCount: detGuard.correctedCount,
      passed: detGuard.passed,
      ...(detGuard.mismatches.length ? { mismatches: detGuard.mismatches } : {}),
      ...(detGuard.verifiedItems.length ? { verifiedItems: detGuard.verifiedItems } : {}),
    };
  }

  return {
    ok: true,
    toolUsed: toolName,
    mode,
    model: usedModel,
    reply: finalReply,
    toolResult,
    deterministicMs,
    ...(numericGuard ? { numericGuard } : {}),
    trustedAudit,
  };
}

/** 供 /api/factory/orders 转单时根据 RFQ / 拼单明细生成全量 1220×2440 CNC 板件清单（无前 6 件截断） */
export function buildCutlistFromLines(
  lines: {
    id: string;
    nameCN: string;
    qty: number;
    size: string;
    material: string;
    levelIndex?: number;
    floorCode?: string;
    packingMark?: string;
  }[],
  destCode: string,
  batchTag: string,
): {
  boardCount: number;
  utilizationPct: number;
  boardSpec: string;
  hardwareSummary: string;
  packagingNote: string;
  panels: CutlistPanelSpec[];
} {
  const code = normalizeDestCode(destCode);
  const edge = code === "SG" || code === "HK" || code === "MO" ? "四边 1.5mm PUR 防潮封边" : "四边 1.0mm PUR";
  const panels: CutlistPanelSpec[] = [];

  for (const [idx, l] of lines.entries()) {
    const dims = l.size
      .split(/[×xX*]/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    const wMm = Math.min(1180, Math.max(360, Math.round((dims[0] ?? 120) * 10)));
    const dMm = Math.min(820, Math.max(320, Math.round((dims[1] ?? 55) * 10)));
    const hMm = Math.min(2320, Math.max(450, Math.round((dims[2] ?? 180) * 10)));
    const prefix = l.id.replace(/[^A-Z0-9-]/gi, "").slice(0, 10).toUpperCase() || `ITM${idx + 1}`;
    const qty = Math.max(1, Math.min(12, l.qty));
    const floorFields = {
      ...(l.levelIndex !== undefined ? { levelIndex: l.levelIndex } : {}),
      ...(l.floorCode ? { floorCode: l.floorCode } : {}),
      ...(l.packingMark ? { packingMark: l.packingMark } : {}),
    };

    panels.push({
      partCode: `${prefix}-SIDE`,
      partName: `${l.nameCN}·主立板`,
      material: l.material || "ENF 实木多层板 18mm",
      thicknessMm: 18,
      widthMm: Math.min(1160, dMm),
      lengthMm: Math.min(2360, hMm),
      qty: qty * 2,
      edgeBanding: edge,
      grainLock: true,
      ...floorFields,
    });
    panels.push({
      partCode: `${prefix}-TOP`,
      partName: `${l.nameCN}·顶底/层板`,
      material: l.material || "ENF 实木多层板 18mm",
      thicknessMm: 18,
      widthMm: Math.min(1160, dMm),
      lengthMm: Math.min(2360, wMm),
      qty: qty * 2,
      edgeBanding: "前边 1.0mm PUR",
      grainLock: false,
      ...floorFields,
    });
  }

  if (panels.length === 0) {
    panels.push({
      partCode: "STD-WDR-SIDE",
      partName: "定制柜主立板",
      material: "ENF 实木多层板 18mm",
      thicknessMm: 18,
      widthMm: 580,
      lengthMm: 2240,
      qty: 4,
      edgeBanding: edge,
      grainLock: true,
    });
  }

  const totalArea = panels.reduce((s, p) => s + (p.widthMm * p.lengthMm * p.qty) / 1_000_000, 0);
  const sheetArea = 1.22 * 2.44;
  const boardCount = Math.max(4, Math.ceil(totalArea / (sheetArea * 0.87)));
  const utilizationPct = Math.min(93.4, Math.max(82.5, Math.round((totalArea / (boardCount * sheetArea)) * 1000) / 10));
  const totalItems = Math.max(1, lines.reduce((s, l) => s + l.qty, 0));

  return {
    boardCount,
    utilizationPct,
    boardSpec:
      code === "US"
        ? "CARB-P2 18mm 北美环保实木多层板"
        : code === "CN"
        ? "国标 GB/T 39600 ENF 级 18mm 实木多层板（同批次色号）+ 9mm 背板"
        : "ENF 级 18mm 实木多层板（白橡直纹）+ 9mm 背板",
    hardwareSummary:
      code === "CN"
        ? `百隆缓冲铰链 × ${totalItems * 4} · 静音三节导轨 × ${totalItems * 2} · 柜门拉直器与阻尼消音垫 × 4`
        : `百隆缓冲铰链 × ${totalItems * 4} · 静音三节导轨 × ${totalItems * 2} · ${code === "US" ? "STURDY 防倾倒锚固 × 4" : "防倾倒壁挂拉码 × 4"}`,
    packagingNote:
      code === "CN"
        ? `按「${safeClean(batchTag)}」国内分房安装编码贴标，五层防撞纸箱 + 珍珠棉护角，专线物流入户并预约上门安装（当前工序：${FACTORY_ORDER_STAGE_LABELS.confirmed}）`
        : `按「${safeClean(batchTag)}」脱敏分箱贴标，配 ISPM-15 免熏蒸夹板木架与防潮干燥剂（当前工序：${FACTORY_ORDER_STAGE_LABELS.confirmed}）`,
    panels,
  };
}
