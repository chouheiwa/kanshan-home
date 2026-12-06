// 工厂回价：校验、从微信回复里解析、逐项审阅（程序核算，不靠模型判断）。
// 审阅思路沿用早期 /quote 报价单审阅：逐行核算 + 合计核对 + 风险分级，只是对象换成工厂给的报价。
import { CERT_KEYS } from "./budget";
import { findItem } from "./catalog";
import { findMarket, isDomesticMarket } from "./markets";
import type { Rfq } from "./rfq";
import type { FactoryQuote, I18n, QuoteExtras, QuoteLine, TaxMode } from "./types";

export type QuoteIssueLevel = "risk" | "warn" | "info" | "ok";
export type QuoteIssue = { level: QuoteIssueLevel; message: I18n };
export type QuoteLineReview = { itemId: string; nameCN: string; qty: number; target: number; ref: number; unit?: number; deltaPct?: number; level: QuoteIssueLevel };
export type QuoteReview = {
  rfqNo: string;
  factory: string;
  lines: QuoteLineReview[];
  issues: QuoteIssue[];
  linesTotal: number;
  extrasTotal: number;
  computedTotal: number;
  statedTotal?: number;
  quotedItems: number;
  taxMode?: TaxMode;
  extras?: QuoteExtras;
  level: QuoteIssueLevel;
};

export function extrasTotalOf(extras?: QuoteExtras): number {
  if (!extras) return 0;
  return Math.round(((extras.cratingCny ?? 0) + (extras.customCny ?? 0) + (extras.deliveryCny ?? 0)) * 100) / 100;
}

const num = (v: unknown, max: number) => {
  const n = typeof v === "string" ? Number(v.replace(/[,，\s¥￥]/g, "")) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n <= max ? Math.round(n * 100) / 100 : undefined;
};
const text = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, max) : undefined);

/** 校验报价输入：只接受这张询价单里的商品 */
export function validateQuote(raw: Record<string, unknown>, rfq: Rfq, source: FactoryQuote["source"]): FactoryQuote {
  const allowed = new Set(rfq.lines.map((l) => l.item.id));
  const lines: QuoteLine[] = (Array.isArray(raw.lines) ? raw.lines : []).flatMap((x: unknown) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const itemId = typeof o.itemId === "string" ? o.itemId : typeof o.item_id === "string" ? o.item_id : "";
    const unitCny = num(o.unitCny ?? o.unit_cny, 1_000_000);
    if (!allowed.has(itemId) || !unitCny) return [];
    const moq = num(o.moq, 100_000);
    return [{ itemId, unitCny, ...(moq ? { moq } : {}) }];
  });
  const uniq = [...new Map(lines.map((l) => [l.itemId, l])).values()];
  if (!uniq.length) throw new Error("No prices for the items in this RFQ.");
  const deposit = num(raw.deposit, 100);
  const q: FactoryQuote = { rfqNo: rfq.no, factory: rfq.factory, createdAt: Date.now(), source, lines: uniq };
  const taxMode = raw.taxMode ?? raw.tax_mode;
  if (taxMode === "ex_tax" || taxMode === "vat13") q.taxMode = taxMode;
  const exRaw = (raw.extras && typeof raw.extras === "object" ? raw.extras : {}) as Record<string, unknown>;
  const cratingCny = num(exRaw.cratingCny ?? raw.cratingCny, 500_000);
  const customCny = num(exRaw.customCny ?? raw.customCny, 500_000);
  const deliveryCny = num(exRaw.deliveryCny ?? raw.deliveryCny, 500_000);
  if (cratingCny || customCny || deliveryCny) {
    q.extras = {
      ...(cratingCny ? { cratingCny } : {}),
      ...(customCny ? { customCny } : {}),
      ...(deliveryCny ? { deliveryCny } : {}),
    };
  }
  const lead = num(raw.leadDays ?? raw.lead_days, 365);
  if (lead) q.leadDays = Math.round(lead);
  if (deposit !== undefined) q.deposit = deposit > 1 ? deposit / 100 : deposit;
  const valid = num(raw.validDays ?? raw.valid_days, 365);
  if (valid) q.validDays = Math.round(valid);
  const total = num(raw.totalCny ?? raw.total_cny, 100_000_000);
  if (total) q.totalCny = total;
  for (const k of ["payment", "packaging", "certs", "notes"] as const) {
    const v = text(raw[k], k === "notes" ? 600 : 200);
    if (v) q[k] = v;
  }
  const rawEcoGrade = raw.ecoGrade ?? raw.eco_grade;
  if (rawEcoGrade === "ENF" || rawEcoGrade === "F4_STAR" || rawEcoGrade === "CARB_P2" || rawEcoGrade === "E0") {
    q.ecoGrade = rawEcoGrade;
  }
  const ecoReportNo = text(raw.ecoReportNo ?? raw.eco_report_no, 80);
  if (ecoReportNo) q.ecoReportNo = ecoReportNo;
  return q;
}

/** 不靠模型的解析：在微信回复里按型号或品名找单价，再抓交期、定金、合计、有效期、包装和认证 */
export function parseQuoteText(input: string, rfq: Rfq): Record<string, unknown> {
  const s = input.replace(/\r/g, "");
  const NUM = String.raw`(?:¥|￥|RMB|CNY)?\s*([0-9][0-9,，]*(?:\.\d+)?)\s*(?:元|块|RMB|CNY)?`;
  const lines = rfq.lines.flatMap((l) => {
    for (const key of [l.item.id, l.nameCN]) {
      const at = s.indexOf(key);
      if (at < 0) continue;
      const rest = s.slice(at + key.length, at + key.length + 80).split("\n")[0];
      // 跳过尺寸（120×60）和数量（x2 / 2件），取第一个像单价的数
      const cleaned = rest.replace(/\d+(?:\.\d+)?\s*[×xX*]\s*\d+(?:\.\d+)?(?:\s*[×xX*]\s*\d+(?:\.\d+)?)?/g, " ").replace(/[×xX*]\s*\d+\s*(?:件|张|把|个|套)?|\d+\s*(?:件|张|把|个|套|天|cm|CM|mm)/g, " ");
      const m = cleaned.match(new RegExp(NUM));
      if (m) {
        const moq = rest.match(/(?:MOQ|起订量?)\s*[:：]?\s*(\d+)/i);
        return [{ itemId: l.item.id, unitCny: m[1], ...(moq ? { moq: moq[1] } : {}) }];
      }
    }
    return [];
  });
  const grab = (re: RegExp) => s.match(re)?.[1];
  const sentence = (re: RegExp) => s.split(/[\n。；;]/).find((x) => re.test(x))?.trim();
  const full = /全款|100\s*%\s*(?:预付|付款|定金)|款到发货/.test(s);
  return {
    lines,
    leadDays: grab(/(?:交期|货期|生产周期|出货)[^0-9\n]{0,8}(\d{1,3})\s*(?:天|日|个工作日)/),
    deposit: full ? 1 : grab(/(\d{1,3})\s*%\s*(?:的)?(?:定金|订金|预付)/) ?? grab(/(?:定金|订金|预付)[^0-9\n]{0,6}(\d{1,3})\s*%/),
    totalCny: grab(/(?:合计|总计|总价|共计)[^0-9\n]{0,8}([0-9][0-9,，]*(?:\.\d+)?)/),
    validDays: grab(/有效期[^0-9\n]{0,6}(\d{1,3})\s*天/),
    payment: sentence(/定金|订金|尾款|付款|全款/),
    packaging: sentence(/木架|纸箱|瓦楞|珍珠棉|包装|打包/),
    certs: (s.match(/Safety Mark|SAA|RCM|PSE|UL|ETL|SIRIM|EMSD|ESMA|ECAS|CE|CCC|ISPM-?15|熏蒸|热处理/gi) ?? []).join(", ") || undefined,
    notes: input.slice(0, 600),
  };
}

const I = (en: string, hans: string, hant: string, ja: string): I18n => ({ en, "zh-Hans": hans, "zh-Hant": hant, ja });

/** 逐项审阅：和目标价、示意参考价比；核对合计（商品 + 附加费）；检查交期、付款、包装、认证、税票、有效期 */
export function reviewQuote(q: FactoryQuote, rfq: Rfq, marketCode: string): QuoteReview {
  const m = findMarket(marketCode)!;
  const byId = new Map(q.lines.map((l) => [l.itemId, l]));
  const issues: QuoteIssue[] = [];
  // 客观容差：含 13% 增值税专票时放宽 +13%；单件散单放宽 +5%，避免误杀老实报全包价的合规工厂
  const vatAllowance = q.taxMode === "vat13" ? 13 : 0;
  const lines: QuoteLineReview[] = rfq.lines.map((l) => {
    const ref = l.item.priceCny;
    const got = byId.get(l.item.id);
    if (!got) return { itemId: l.item.id, nameCN: l.nameCN, qty: l.qty, target: l.target, ref, level: "warn" as const };
    const deltaPct = Math.round(((got.unitCny - ref) / ref) * 100);
    const highThreshold = 15 + vatAllowance + (l.qty === 1 ? 5 : 0);
    const level: QuoteIssueLevel = deltaPct > highThreshold ? "risk" : deltaPct < -25 ? "warn" : got.unitCny <= l.target ? "ok" : "info";
    return { itemId: l.item.id, nameCN: l.nameCN, qty: l.qty, target: l.target, ref, unit: got.unitCny, deltaPct, level };
  });
  const linesTotal = Math.round(lines.reduce((s, l) => s + (l.unit ?? 0) * l.qty, 0) * 100) / 100;
  const extrasTotal = extrasTotalOf(q.extras);
  const computedTotal = Math.round((linesTotal + extrasTotal) * 100) / 100;

  const itemById = new Map(rfq.lines.map((l) => [l.item.id, l.item]));
  for (const l of lines) {
    const it = itemById.get(l.itemId) ?? findItem(l.itemId);
    const nameEn = it?.name.en ?? l.nameCN;
    const nameHant = it?.name["zh-Hant"] ?? l.nameCN;
    const nameJa = it?.name.ja ?? l.nameCN;
    if (l.unit === undefined)
      issues.push({ level: "warn", message: I(`${nameEn}: not quoted. Ask the factory for this item.`, `${l.nameCN}：没有报价，请追问工厂。`, `${nameHant}：冇報價，要追問工廠。`, `${nameJa}：見積がありません。工場に確認してください。`) });
    else if (l.level === "risk")
      issues.push({ level: "risk", message: I(`${nameEn}: ¥${l.unit} is ${l.deltaPct}% above the reference ¥${l.ref}. Negotiate or compare another factory.`, `${l.nameCN}：报价 ¥${l.unit}，比参考价 ¥${l.ref} 高 ${l.deltaPct}%，建议还价或找第二家比价。`, `${nameHant}：報價 ¥${l.unit}，比參考價 ¥${l.ref} 高 ${l.deltaPct}%，建議還價或者搵第二間比較。`, `${nameJa}：¥${l.unit} は参考価格 ¥${l.ref} より ${l.deltaPct}% 高いです。価格交渉か相見積をおすすめします。`) });
    else if (l.level === "warn")
      issues.push({ level: "warn", message: I(`${nameEn}: ¥${l.unit} is ${-l.deltaPct!}% below the reference. Check the material, thickness and hardware have not been downgraded.`, `${l.nameCN}：报价 ¥${l.unit}，比参考价低 ${-l.deltaPct!}%。确认材质、板厚、五金没有降级。`, `${nameHant}：報價 ¥${l.unit}，比參考價低 ${-l.deltaPct!}%。確認材質、板厚、五金冇降級。`, `${nameJa}：¥${l.unit} は参考価格より ${-l.deltaPct!}% 安いです。素材・板厚・金具の格下げがないか確認してください。`) });
  }
  if (q.totalCny !== undefined && Math.abs(q.totalCny - computedTotal) > 1)
    issues.push({ level: "risk", message: I(`The factory's total ¥${q.totalCny} does not match ${extrasTotal ? "items + extras" : "unit price × quantity"} = ¥${computedTotal} (difference ¥${Math.round((q.totalCny - computedTotal) * 100) / 100}).`, `工厂写的合计 ¥${q.totalCny}，和${extrasTotal ? "商品小计 + 附加费" : "单价 × 数量"}算出的 ¥${computedTotal} 不一致（差 ¥${Math.round((q.totalCny - computedTotal) * 100) / 100}）。`, `工廠寫嘅合計 ¥${q.totalCny}，同${extrasTotal ? "商品小計 + 附加費" : "單價 × 數量"}計出嚟嘅 ¥${computedTotal} 唔夾（差 ¥${Math.round((q.totalCny - computedTotal) * 100) / 100}）。`, `工場の合計 ¥${q.totalCny} が${extrasTotal ? "明細＋付帯費用" : "単価 × 数量"} = ¥${computedTotal} と一致しません（差額 ¥${Math.round((q.totalCny - computedTotal) * 100) / 100}）。`) });
  if (q.needsReconfirm)
    issues.push({ level: "warn", message: I(`Factory submitted revision v${q.revision ?? 2} after you accepted the previous quote. Review the updated prices and click "Use these prices" again.`, `工厂提交了修订版报价（v${q.revision ?? 2}），请重新核对最新价格和条款后再点击「按报价算」。`, `工廠提交咗修訂版報價（v${q.revision ?? 2}），請重新核對最新價錢同條款再撳「按報價計」。`, `工場が改訂版見積（v${q.revision ?? 2}）を提出しました。最新内容を確認のうえ再採用してください。`) });
  const domestic = isDomesticMarket(m.code);
  if (q.taxMode === "ex_tax")
    issues.push({
      level: "info",
      message: domestic
        ? I("Ex-factory price without 13% VAT invoice (ask if a standard domestic invoice is needed).", "报价为出厂未税价（国内直采如需开具普通发票或 13% 增值税专票，请与工厂确认税点）。", "報價為出廠未稅價（國內直採如需開票請與工廠確認稅點）。", "中国国内増値税抜きの工場渡し価格です。")
        : I("Ex-factory price without China VAT invoice (standard for personal LCL consolidation via forwarder).", "报价为出厂未税价（个人找货代拼箱买单出口常见做法；如需开 13% 增值税专票通常另加税点）。", "報價為出廠未稅價（個人搵貨代拼箱買單出口常見做法；如需開 13% 增值稅專票通常另加稅點）。", "中国国内付加価値税（増値税）抜きの工場渡し価格です（個人混載輸送では一般的）。"),
    });
  if (q.taxMode === "vat13")
    issues.push({
      level: "info",
      message: domestic
        ? I("Includes 13% China VAT invoice (compliant domestic purchase invoice).", "报价含 13% 增值税专票（国内直发含税合规开票）。", "報價含 13% 增值稅專票（國內直發含稅開票）。", "中国国内 13% 増値税インボイス込みの見積です。")
        : I("Includes 13% China VAT invoice (formal export / tax refund eligible).", "报价含 13% 增值税专票（适用于正规报关出口）。", "報價含 13% 增值稅專票（適用於正規報關出口）。", "中国 13% 増値税インボイス込みの見積です。"),
    });
  if (q.leadDays === undefined)
    issues.push({ level: "warn", message: I("No lead time stated. Ask for the production time from deposit.", "没写交期，请问清从付定金起算的生产周期。", "冇寫交期，要問清由俾訂金計起嘅生產期。", "納期の記載がありません。手付金からの生産期間を確認してください。") });
  else if (q.leadDays > rfq.leadDays)
    issues.push({ level: "warn", message: I(`Lead time ${q.leadDays} days is longer than the ${rfq.leadDays} days requested — check your move-in timeline.`, `交期 ${q.leadDays} 天，比询价要求的 ${rfq.leadDays} 天长，核对一下入住时间线。`, `交期 ${q.leadDays} 日，比詢價要求嘅 ${rfq.leadDays} 日長，對一對入伙時間線。`, `納期 ${q.leadDays} 日は依頼した ${rfq.leadDays} 日より長いです。入居スケジュールを確認してください。`) });
  if (q.deposit === undefined && !q.payment)
    issues.push({ level: "warn", message: I("Payment terms missing. Typical: 30% deposit, 70% after inspection.", "没写付款方式。常见做法：30% 定金，验货合格后付 70%。", "冇寫付款方式。一般做法：30% 訂金，驗貨合格後俾 70%。", "支払条件がありません。一般的には手付金 30%、検品合格後に 70% です。") });
  else if ((q.deposit ?? 0) >= 0.5)
    issues.push({ level: "risk", message: I(`Deposit of ${Math.round((q.deposit ?? 0) * 100)}% is high. Keep most of the money until the goods pass inspection.`, `定金 ${Math.round((q.deposit ?? 0) * 100)}% 偏高。大部分货款应留到验货合格后再付。`, `訂金 ${Math.round((q.deposit ?? 0) * 100)}% 偏高。大部分貨款應該留到驗貨合格先俾。`, `手付金 ${Math.round((q.deposit ?? 0) * 100)}% は高めです。代金の大半は検品合格後に支払いましょう。`) });
  if (domestic) {
    if (!q.packaging) {
      issues.push({ level: "warn", message: I("Domestic protective packaging not confirmed (corner guards, 5-ply cartons, foam padding).", "未确认国内防撞护角包装（五层瓦楞箱 + 护角 + 珍珠棉，易碎件防撞木框）。", "未確認國內防撞護角包裝（五層紙箱 + 護角 + 珍珠棉）。", "国内向け保護梱包（コーナーガード・5層段ボール）が未確認です。") });
    }
    const domesticServiceText = `${q.packaging ?? ""} ${q.notes ?? ""}`;
    if (!/安装|上门|入户|复尺/.test(domesticServiceText)) {
      issues.push({ level: "info", message: I("Confirm whether door-to-door logistics and on-site installation are included.", "建议向工厂书面确认国内专线入户及上门安装调平是否包含在内。", "建議向工廠確認國內專線入戶及上門安裝是否包含在內。", "玄関先搬入および現地設置が含まれるか確認してください。") });
    }
    if (!/质保|保修|售后|破损包赔/.test(domesticServiceText)) {
      issues.push({ level: "info", message: I("No warranty clause noted (recommend ≥2 years structure, ≥5 years hardware).", "报价未写售后质保条款，建议明确主体质保 ≥2 年、五金 ≥5 年及运输破损包赔。", "報價未寫售後質保條款，建議明確主體質保 ≥2 年、五金 ≥5 年。", "保証条件の記載がありません（本体2年以上・金具5年以上を推奨）。") });
    }
  } else {
    if (!q.packaging)
      issues.push({ level: "warn", message: I("Export packaging not confirmed (5-ply cartons, corner guards, crates for fragile parts).", "没有确认出口包装（五层瓦楞箱、护角，易碎件打木架）。", "冇確認出口包裝（五層坑紙箱、護角，易碎件打木架）。", "輸出梱包（5層段ボール・コーナーガード・割れ物の木枠）が未確認です。") });
    else if (/木架|木箱|托盘|crate|pallet/i.test(q.packaging) && !/ISPM|熏蒸|热处理|IPPC/i.test(`${q.packaging} ${q.certs ?? ""}`))
      issues.push({ level: "warn", message: I("Wooden crates or pallets must be ISPM-15 treated and marked — ask the factory to confirm.", "木架或托盘必须经 ISPM-15 处理并带标识，请工厂确认。", "木架或卡板一定要經 ISPM-15 處理兼有標記，要工廠確認。", "木枠・パレットは ISPM-15 処理と表示が必要です。工場に確認してください。") });
  }
  const demandsEnf = rfq.requirements.some((r) => /ENF|F☆☆☆☆|CARB-P2|母婴|空气健康/.test(r));
  if (q.ecoGrade) {
    if (demandsEnf && q.ecoGrade === "E0") {
      issues.push({ level: "warn", message: I("Quote declares E0 boards, while the RFQ requests ENF / F☆☆☆☆ / CARB-P2 grade.", "工厂声明环保等级为 E0 级，低于本单要求的 ENF / F☆☆☆☆ / CARB-P2 环保标准，请确认升级板材。", "工廠聲明環保等級為 E0 級，低於本單要求嘅 ENF / F☆☆☆☆ 標準。", "見積の環境等級がE0で、依頼基準（ENF/F☆☆☆☆）を下回っています。") });
    } else {
      issues.push({
        level: "info",
        message: I(
          `Eco grade declared: ${q.ecoGrade}${q.ecoReportNo ? ` (Report #${q.ecoReportNo})` : ""}.`,
          `工厂已声明环保等级：${q.ecoGrade}${q.ecoReportNo ? `（CMA/SGS 检测号 ${q.ecoReportNo}）` : "（建议出货前附 CMA/SGS 同批次检测报告）"}。`,
          `工廠已聲明環保等級：${q.ecoGrade}${q.ecoReportNo ? `（檢測號 ${q.ecoReportNo}）` : ""}。`,
          `環境等級の申告あり：${q.ecoGrade}${q.ecoReportNo ? `（検査番号 ${q.ecoReportNo}）` : ""}。`,
        ),
      });
    }
  } else if (demandsEnf && !/ENF|F4|F☆☆☆☆|CARB/i.test(`${q.certs ?? ""} ${q.notes ?? ""}`)) {
    issues.push({ level: "warn", message: I("RFQ requires ENF / low-VOC boards, but no eco grade or CMA/SGS report number was provided.", "本单有 ENF / 母婴低甲醛要求，但报价未填写环保等级或 CMA/SGS 检测批次号，请工厂补充声明。", "本單有 ENF 低甲醛要求，但報價未填寫環保等級或檢測號。", "ENF/低VOC基準の指定がありますが、環境等級・検査番号が未記載です。") });
  }
  const electric = rfq.lines.filter((l) => l.item.electric);
  const keys = CERT_KEYS[m.code] ?? [];
  if (electric.length && keys.length && !keys.some((k) => `${q.certs ?? ""} ${q.notes ?? ""}`.toLowerCase().includes(k.toLowerCase())))
    issues.push({ level: "risk", message: I(`Lamps / electrical items: no ${m.electricCert} certificate mentioned. Without it they may be refused or unsafe to use.`, `灯具 / 带电产品：报价里没有提到 ${m.electricCert} 认证。没有认证可能无法清关或存在安全隐患。`, `燈具 / 帶電產品：報價冇提到 ${m.electricCert} 認證。冇認證可能清唔到關或者有安全隱患。`, `照明・電気製品：${m.electricCert} 認証の記載がありません。通関できない、または安全上の問題があるおそれがあります。`) });
  if (q.validDays !== undefined && q.validDays < 7)
    issues.push({ level: "info", message: I(`Quote valid for only ${q.validDays} days.`, `报价只在 ${q.validDays} 天内有效。`, `報價只係 ${q.validDays} 日內有效。`, `見積の有効期限は ${q.validDays} 日のみです。`) });
  const level: QuoteIssueLevel = issues.some((i) => i.level === "risk") ? "risk" : issues.some((i) => i.level === "warn") ? "warn" : "ok";
  return { rfqNo: rfq.no, factory: rfq.factory, lines, issues, linesTotal, extrasTotal, computedTotal, statedTotal: q.totalCny, quotedItems: q.lines.length, taxMode: q.taxMode, extras: q.extras, level };
}
