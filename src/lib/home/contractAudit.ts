// Stage 2: Deterministic renovation contract risk-clause auditor (4 languages).
// Distilled structured engineering/contract thresholds rewritten originally in en / zh-Hans / zh-Hant / ja.
import { tr } from "./electric/labels";
import type { I18n } from "./types";

export type ContractCategory =
  | "payment"
  | "warranty"
  | "variation"
  | "materials"
  | "delay"
  | "subcontract"
  | "boq";

export type ContractClauseCheck = {
  id: string;
  category: ContractCategory;
  status: "pass" | "warn" | "risk" | "missing";
  title: I18n;
  finding: I18n;
  question: I18n;
  threshold?: string;
};

export type ContractExtracted = {
  upfrontPct?: number;
  finalRetentionPct?: number;
  variationCapPct?: number;
  warrantyYears?: number;
  waterproofWarrantyYears?: number;
  delayPenaltyMentioned: boolean;
  ownerPenaltyMentioned: boolean;
  hasBrandSpecLock: boolean;
  allowsEquivalentSub: boolean;
  hasItemizedBoq: boolean;
  bansUnauthorizedSubcontract: boolean;
};

export type ContractAuditResult = {
  score: number; // 0–100
  riskLevel: "low" | "medium" | "high";
  summary: I18n;
  checks: ContractClauseCheck[];
  extracted: ContractExtracted;
  explain: I18n[];
};

function firstMatchNum(text: string, patterns: RegExp[]): number | undefined {
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m && m[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

export function auditRenovationContract(
  rawText: string,
  opts: { market?: string; currency?: string; totalAmount?: number } = {},
): ContractAuditResult {
  const text = rawText.slice(0, 24000);
  const market = (opts.market ?? "SG").toUpperCase();

  // Extract structured clause numbers (never cross comma/semicolon clause boundaries)
  const upfrontPct = firstMatchNum(text, [
    /(\d{1,2}(?:\.\d+)?)\s*%[^\n\r,;，；]{0,18}(?:deposit|upfront|down\s*payment|upon\s*signing|首付|首期|开工|签约|定金)/i,
    /(?:deposit|upfront|down\s*payment|upon\s*signing|首付|首期款?|开工款?|签约付|定金)[^\n\r\d,;，；]{0,18}(\d{1,2}(?:\.\d+)?)\s*%/i,
  ]);
  const finalRetentionPct = firstMatchNum(text, [
    /(\d{1,2}(?:\.\d+)?)\s*%[^\n\r,;，；]{0,20}(?:final\s*(?:payment|retention|balance)|after\s*(?:handover|completion)|handover|尾款|竣工|验收合格|质保金)/i,
    /(?:final\s*(?:payment|retention|balance)|upon\s*(?:handover|completion)|retention|尾款|竣工验收后?|验收合格后?付?|质保金)[^\n\r\d,;，；]{0,18}(\d{1,2}(?:\.\d+)?)\s*%/i,
  ]);
  const variationCapPct = firstMatchNum(text, [
    /(?:variation\s*(?:order|cap|limit)?|vo\s*cap|extra\s*works?|增项(?:上限|不超过|控制在)?|变更费用?)[^\n\r\d,;，；]{0,24}(\d{1,2}(?:\.\d+)?)\s*%/i,
    /(\d{1,2}(?:\.\d+)?)\s*%[^\n\r,;，；]{0,18}(?:variation|extra\s*works|cap|增项)/i,
  ]);
  const warrantyYears = firstMatchNum(text, [
    /(?:general\s*warranty|workmanship\s*warranty|defect\s*liability|overall\s*warranty|基础工程?保修|整装保修|保修期?|质保期?|保証期間)[^\n\r\d,;，；]{0,18}(\d{1,2})\s*(?:year|yr|年)/i,
    /(\d{1,2})\s*(?:year|yr|年)[^\n\r,;，；]{0,22}(?:general|workmanship|overall|基础|整装)?[^\n\r,;，；]{0,12}(?:warranty|defect\s*liability|保修|质保|保証)/i,
  ]);
  const waterproofWarrantyYears = firstMatchNum(text, [
    /(?:waterproof(?:ing)?|mep|concealed|plumbing|防水|隐蔽工程|水电)[^\n\r\d,;，；]{0,24}(\d{1,2})\s*(?:year|yr|年)/i,
    /(\d{1,2})\s*(?:year|yr|年)[^\n\r,;，；]{0,24}(?:waterproof(?:ing)?|concealed|plumbing|防水|隐蔽)/i,
  ]);

  const delayPenaltyMentioned = /(?:liquidated\s*damages|delay\s*penalt|late\s*completion|per\s*day\s*delay|逾期(?:违约金|每日|每天|赔偿)|工期延误.*?(?:违约|赔|扣)|遅延損害金)/i.test(text);
  const ownerPenaltyMentioned = /(?:late\s*payment\s*(?:interest|fee|penalty)|逾期付款.*?违约|拖欠.*?(?:违约|滞纳金))/i.test(text);
  const hasBrandSpecLock = /(?:brand\s*(?:and|,)?\s*model|exact\s*(?:brand|sku|spec)|品牌[、,及与和]?(?:型号|规格)|环保等级|ENF|E0|品番[・,及]?仕様)/i.test(text);
  const allowsEquivalentSub = /(?:equivalent\s*brand|similar\s*grade|or\s*equivalent|contractor'?s\s*discretion|同档次|同级别|同等品质|或同等品牌|同等品)/i.test(text);
  const hasItemizedBoq = /(?:itemi[sz]ed\s*(?:quotation|boq|schedule)|attached\s*drawing|清单附件|明细报价单|施工图(?:纸)?作为附件|内訳明細書)/i.test(text);
  const bansUnauthorizedSubcontract = /(?:no\s*subcontract|not\s*subcontract|written\s*consent.*?subcontract|禁止转包|不得擅自(?:转包|分包)|無断下請け禁止)/i.test(text);
  const requiresWrittenVo = /(?:written\s*(?:approval|consent|sign-?off)[^\n\r]{0,40}(?:variation|extra\s*work|change|add-?on)|(?:variation|extra\s*work|add-?on)[^\n\r]{0,40}written\s*(?:approval|consent|sign-?off)|signed\s*variation\s*order|书面确认[^\n\r]{0,20}(?:增项|变更)|(?:增项|变更)[^\n\r]{0,20}(?:书面确认|签字确认)|签字确认后方可施工|書面合意)/i.test(text);
  const noRetention = /(?:100%\s*(?:before|prior\s*to)\s*(?:handover|completion)|full\s*payment\s*before\s*handover|竣工前付清|完工前付全款|验收前付清)/i.test(text);

  const checks: ContractClauseCheck[] = [];

  // 1. Payment milestone check
  if (upfrontPct !== undefined && upfrontPct > 45) {
    checks.push({
      id: "payment_upfront_high",
      category: "payment",
      status: "risk",
      threshold: "≤ 30–35%",
      title: tr("High upfront deposit", "首付款比例偏高", "首期款比例偏高", "着手金（前払い）が高すぎます"),
      finding: tr(
        `Upfront deposit is ${upfrontPct}% (recommended ≤ 30–35%). Heavy front-loading reduces homeowner leverage if workmanship slips.`,
        `合同约定首付 ${upfrontPct}%（建议 ≤ 30–35%）。前期付款过重会导致后续出现工期或工艺问题时业主缺乏制约力。`,
        `合約約定首期 ${upfrontPct}%（建議 ≤ 30–35%）。前期付款過重會令業主失去對工期同工藝嘅話語權。`,
        `着手金が ${upfrontPct}%（推奨 30〜35% 以下）です。前払い比率が高いと品質トラブル時の交渉力が下がります。`,
      ),
      question: tr(
        "Negotiate milestone payments tied to inspection sign-offs (e.g. 30% deposit / 30% after MEP & waterproofing / 30% after tiling & carpentry / 10% after final handover).",
        "要求改为按节点验收合格后分期付款（如 30% 开工 / 30% 水电防水验收 / 30% 瓦木验收 / 10% 竣工验收尾款）。",
        "要求改為按階段驗收合格後分期付款（如 30% / 30% / 30% / 10% 竣工尾款）。",
        "工程検査の合格ごとの分割払い（例：30% / 30% / 30% / 引渡し後10%）への変更を交渉してください。",
      ),
    });
  } else if (upfrontPct !== undefined && upfrontPct > 35) {
    checks.push({
      id: "payment_upfront_warn",
      category: "payment",
      status: "warn",
      threshold: "≤ 30–35%",
      title: tr("Upfront deposit slightly high", "首付款略高", "首期款略高", "着手金がやや高め"),
      finding: tr(
        `Upfront deposit is ${upfrontPct}%; standard homeowner-safe cap is 30–35%.`,
        `首付比例为 ${upfrontPct}%，略高于建议的 30–35% 区间。`,
        `首期比例係 ${upfrontPct}%，略高過建議嘅 30–35%。`,
        `着手金は ${upfrontPct}% で、一般的な推奨上限（30〜35%）をやや上回っています。`,
      ),
      question: tr(
        "Confirm payment triggers are tied to passing each phase inspection rather than calendar dates.",
        "确认每笔进度款以「阶段验收合格」而非单纯按日期触发。",
        "確認每筆進度款係按「驗收合格」而唔係按日期觸發。",
        "各支払いが日付ではなく工程検査の合格を条件とすることを確認してください。",
      ),
    });
  } else if (upfrontPct !== undefined) {
    checks.push({
      id: "payment_upfront_ok",
      category: "payment",
      status: "pass",
      threshold: "≤ 35%",
      title: tr("Reasonable upfront deposit", "首付比例合理", "首期比例合理", "着手金比率は適切"),
      finding: tr(
        `Upfront deposit (${upfrontPct}%) is within the recommended ≤ 35% range.`,
        `首付比例（${upfrontPct}%）在建议的 ≤ 35% 合理区间内。`,
        `首期比例（${upfrontPct}%）喺建議嘅 ≤ 35% 範圍內。`,
        `着手金（${upfrontPct}%）は推奨範囲（35%以下）内です。`,
      ),
      question: tr(
        "Ensure all milestone releases require written phase sign-off.",
        "确保各节点付款均以书面验收合格为前提。",
        "確保各階段付款均須書面驗收合格。",
        "各工程の支払いに書面での検査合格を条件付けてください。",
      ),
    });
  } else {
    checks.push({
      id: "payment_missing",
      category: "payment",
      status: "missing",
      threshold: "30/30/30/10",
      title: tr("Payment milestones not specified", "未写明分期付款节点", "未寫明分期付款節點", "分割払い条件の記載なし"),
      finding: tr(
        "No clear milestone payment percentages were found in the contract text.",
        "合同正文未明确各施工节点的付款比例。",
        "合約正文未寫清各施工階段嘅付款比例。",
        "契約文面に工程ごとの支払割合が明記されていません。",
      ),
      question: tr(
        "Write an explicit milestone payment schedule with ≥ 5–10% held until final handover acceptance.",
        "补充明确的分期付款节点，并约定至少 5–10% 尾款在竣工验收合格后支付。",
        "補充明確嘅分期付款表，並留至少 5–10% 尾數喺竣工驗收合格後先俾。",
        "工程別の支払スケジュールと、引渡し合格後の残金（5〜10%以上）を明記してください。",
      ),
    });
  }

  // Final retention check
  if (noRetention || (finalRetentionPct !== undefined && finalRetentionPct < 5)) {
    checks.push({
      id: "payment_retention_risk",
      category: "payment",
      status: "risk",
      threshold: "≥ 5–10%",
      title: tr("Missing / insufficient final handover retention", "缺少或过低的竣工验收尾款", "缺少或過低嘅竣工驗收尾數", "引渡し後残金（留保金）が不足"),
      finding: tr(
        noRetention
          ? "Contract asks for 100% payment before final handover — severe punch-list abandonment risk."
          : `Final retention after handover is only ${finalRetentionPct}% (recommended ≥ 5–10%).`,
        noRetention
          ? "合同要求验收或竣工前付清全款，极易导致尾项整改无人跟进。"
          : `竣工验收尾款仅 ${finalRetentionPct}%（建议保留 ≥ 5–10%）。`,
        noRetention
          ? "合約要求驗收前付清全款，好易出現執漏無人跟進。"
          : `竣工尾數得 ${finalRetentionPct}%（建議留 ≥ 5–10%）。`,
        noRetention
          ? "引渡し・完了検査前の全額支払いが求められており、手直し放置のリスクが高いです。"
          : `引渡し後の残金が ${finalRetentionPct}% のみです（推奨 5〜10% 以上）。`,
      ),
      question: tr(
        "Retain at least 5–10% payable only after all snagging / punch-list defects are rectified.",
        "坚持保留 5–10% 尾款，写明「竣工总验收且整改清零后 7 日内支付」。",
        "堅持留 5–10% 尾數，寫明「執漏完成並書面驗收後先支付」。",
        "是正（手直し）完了・書面検収後に支払う残金 5〜10% を必ず確保してください。",
      ),
    });
  }

  // 2. Variation Order (VO) cap & written sign-off
  if (variationCapPct !== undefined && variationCapPct > 10) {
    checks.push({
      id: "vo_cap_high",
      category: "variation",
      status: "warn",
      threshold: "≤ 5–8%",
      title: tr("High variation-order (add-on) cap", "增项上限比例偏高", "增項上限比例偏高", "追加工事の上限比率が高め"),
      finding: tr(
        `Variation order allowance is capped at ${variationCapPct}%. Homeowner-friendly contracts cap contractor-side variations at ≤ 5–8%.`,
        `合同约定增项上限 ${variationCapPct}%，偏高（建议非业主主动变更增项控制在 ≤ 5–8%）。`,
        `合約約定增項上限 ${variationCapPct}%，偏高（建議非業主主動改動控制在 ≤ 5–8%）。`,
        `追加工事上限が ${variationCapPct}% です（施主都合以外の追加は 5〜8% 以下が推奨）。`,
      ),
      question: tr(
        "Lower the non-owner variation cap to 5% and state that unapproved verbal extras are not payable.",
        "将非业主主动变更导致的增项上限压低至 5%，并写明未经业主书面签字的增项一律不予结算。",
        "將非業主主動改動增項上限降至 5%，並寫明未經書面簽字嘅增項不予結算。",
        "施主都合以外の追加上限を 5% 以下とし、書面承認のない追加請求は無効と明記してください。",
      ),
    });
  } else if (variationCapPct === undefined || !requiresWrittenVo) {
    checks.push({
      id: "vo_missing",
      category: "variation",
      status: "risk",
      threshold: "≤ 5% + written VO",
      title: tr("No variation-order cap or written sign-off rule", "缺少增项上限与书面签字确认条款", "缺少增項上限與書面簽字條款", "追加工事の上限・書面承認ルールなし"),
      finding: tr(
        "The contract lacks a hard cap on contractor-side add-ons and/or mandatory written approval prior to extra work.",
        "合同未约定「增项比例上限」或「未经书面确认增项不予结算」，是装修超支最常见的漏洞。",
        "合約冇寫「增項上限」或者「未經書面確認唔計數」，係最常見嘅超支陷阱。",
        "追加工事の上限や事前書面承認ルールが未記載で、予算超過トラブルの典型要因です。",
      ),
      question: tr(
        "Add: 'Contractor-initiated variations shall not exceed 5% of contract sum; any extra work without prior signed written VO is void.'",
        "补充条款：「非业主主动提出的设计变更，增项总额不得超过合同总价的 5%；未经业主事前书面签价确认的增项视为免费。」",
        "補充條款：「非業主主動改動嘅增項唔超過總價 5%；未經事前書面簽價確認嘅增項唔使俾錢。」",
        "「施主都合以外の追加は総額の5%以内、事前書面合意のない追加工事は請求不可」と追記してください。",
      ),
    });
  } else {
    checks.push({
      id: "vo_ok",
      category: "variation",
      status: "pass",
      threshold: `≤ ${variationCapPct}%`,
      title: tr("Variation cap & written sign-off present", "已约定增项上限与书面确认", "已約定增項上限與書面確認", "追加工事の上限・書面承認あり"),
      finding: tr(
        `Variations are capped at ${variationCapPct}% with written approval required.`,
        `已约定增项上限 ${variationCapPct}% 及书面签字确认机制。`,
        `已約定增項上限 ${variationCapPct}% 及書面確認。`,
        `追加工事上限 ${variationCapPct}% および書面承認条項があります。`,
      ),
      question: tr(
        "Keep a copy of every signed variation order with unit rates matching the original BOQ.",
        "施工期间保留每份书面变更单，并约定变更单价沿用原报价单单价。",
        "保留每份書面變更單，並沿用原報價單單價。",
        "変更指示書は元見積の単価準拠で都度控えを保管してください。",
      ),
    });
  }

  // 3. Warranty (general ≥ 2y, waterproofing/MEP ≥ 5y)
  if (warrantyYears === undefined && waterproofWarrantyYears === undefined) {
    checks.push({
      id: "warranty_missing",
      category: "warranty",
      status: "risk",
      threshold: "≥ 2 yr general / ≥ 5 yr waterproof",
      title: tr("Warranty period not specified", "未写明工程保修年限", "未寫明工程保養年期", "保証期間の記載なし"),
      finding: tr(
        "No workmanship or waterproofing/MEP warranty period was found.",
        "合同未约定基础工程及防水/隐蔽水电的保修年限与响应时效。",
        "合約未寫明基礎工程同防水／水電保養年期。",
        "施工保証および防水・隠蔽設備の保証年数が明記されていません。",
      ),
      question: tr(
        "Specify ≥ 1–2 years general workmanship warranty, ≥ 5 years waterproofing/concealed MEP warranty, and response within 48 hours.",
        "明确写明：基础装修保修 ≥ 2 年，防水与隐蔽水电工程保修 ≥ 5 年，报修后 48 小时内上门处理。",
        "寫明：基礎裝修保養 ≥ 2 年，防水及隱蔽水電保養 ≥ 5 年，48 小時內跟進。",
        "一般施工保証 2年以上、防水・隠蔽配管保証 5年以上、不具合連絡後48時間以内の対応を明記してください。",
      ),
    });
  } else if ((warrantyYears !== undefined && warrantyYears < 1) || (waterproofWarrantyYears !== undefined && waterproofWarrantyYears < 3)) {
    checks.push({
      id: "warranty_short",
      category: "warranty",
      status: "warn",
      threshold: "≥ 2 yr / ≥ 5 yr WP",
      title: tr("Warranty duration below standard", "保修年限偏短", "保養年期偏短", "保証期間が短め"),
      finding: tr(
        `Stated warranty (general: ${warrantyYears ?? "—"} yr, waterproofing/MEP: ${waterproofWarrantyYears ?? "—"} yr) is shorter than industry standard (2 yr general / 5 yr waterproofing).`,
        `约定保修（基础 ${warrantyYears ?? "未写"} 年 / 防水隐蔽 ${waterproofWarrantyYears ?? "未写"} 年）低于常规标准（基础 2 年 / 防水防渗漏 5 年）。`,
        `約定保養（基礎 ${warrantyYears ?? "未寫"} 年 / 防水 ${waterproofWarrantyYears ?? "未寫"} 年）低於標準（基礎 2 年 / 防水 5 年）。`,
        `記載の保証期間（一般 ${warrantyYears ?? "未記載"}年／防水 ${waterproofWarrantyYears ?? "未記載"}年）は標準（2年／防水5年）より短いです。`,
      ),
      question: tr(
        "Request 2 years general warranty and 5 years waterproofing/concealed pipe warranty in writing.",
        "要求将基础保修提升至 2 年、防水防渗漏提升至 5 年并出具书面保修卡。",
        "要求基礎保養 2 年、防水防滲漏 5 年並提供保養書。",
        "一般2年・防水5年の保証書発行を依頼してください。",
      ),
    });
  } else {
    checks.push({
      id: "warranty_ok",
      category: "warranty",
      status: "pass",
      threshold: "≥ 2 yr / ≥ 5 yr WP",
      title: tr("Warranty clauses specified", "已写明保修年限", "已寫明保養年期", "保証期間の記載あり"),
      finding: tr(
        `General warranty: ${warrantyYears ?? "noted"} yr${waterproofWarrantyYears ? `; waterproofing/MEP: ${waterproofWarrantyYears} yr` : ""}.`,
        `已写明基础保修 ${warrantyYears ?? "有约定"} 年${waterproofWarrantyYears ? `，防水/水电保修 ${waterproofWarrantyYears} 年` : ""}。`,
        `已寫明基礎保養 ${warrantyYears ?? "有約定"} 年${waterproofWarrantyYears ? `，防水保養 ${waterproofWarrantyYears} 年` : ""}。`,
        `一般保証 ${warrantyYears ?? "記載あり"} 年${waterproofWarrantyYears ? `、防水・設備保証 ${waterproofWarrantyYears} 年` : ""}。`,
      ),
      question: tr(
        "Confirm warranty starts from the final signed handover date, not the contract signing date.",
        "确认保修期自「竣工验收合格签字日」起算，而非签约日或开工日。",
        "確認保養期由「竣工驗收簽字日」起計，唔係簽約日。",
        "保証開始日が契約日ではなく「引渡し完了日」であることを確認してください。",
      ),
    });
  }

  // 4. Material brand / model / eco-grade lock
  if (allowsEquivalentSub) {
    checks.push({
      id: "materials_equivalent_risk",
      category: "materials",
      status: "risk",
      threshold: "Exact brand + model + eco-grade",
      title: tr("Loose 'equivalent brand' substitution loophole", "存在「同档次/同等品牌」偷换材料漏洞", "存在「同檔次／同等品牌」換料漏洞", "「同等品可」の曖昧な材料代替条項"),
      finding: tr(
        "The text permits substituting 'equivalent / similar grade' materials, which can lead to cheaper downgrades on pipes, wires, putty, or boards.",
        "合同出现「同档次 / 同级别 / 同等品牌」等模糊措辞，水电辅材、板材和腻子容易被降级替换。",
        "合約有「同檔次／同級別」模糊字眼，水電輔材同板材容易被降級。",
        "「同等品」などの曖昧な代替許可があり、電線・配管・ボード等のグレード低下リスクがあります。",
      ),
      question: tr(
        "Replace 'or equivalent' with exact brand, series, model/SKU, thickness and eco-grade (ENF/E0), requiring written owner consent for any change.",
        "删除「同档次/同等品牌」，在材料明细表写死品牌、系列、型号、规格和环保等级（ENF/E0），换料须业主书面同意。",
        "刪走「同檔次」，寫死品牌、型號、規格同環保等級（ENF/E0），換料須業主書面同意。",
        "「同等品」を削除し、メーカー・品番・厚み・ホルムアルデヒド等級を明記、変更時は施主書面承認必須としてください。",
      ),
    });
  } else if (!hasBrandSpecLock) {
    checks.push({
      id: "materials_missing",
      category: "materials",
      status: "warn",
      threshold: "Brand + SKU + eco-grade",
      title: tr("Material brands & specs not locked", "未锁定主辅材品牌、型号与环保等级", "未鎖定主輔材品牌與型號", "材料メーカー・品番の特定なし"),
      finding: tr(
        "No explicit brand, model, or environmental grade (E0/ENF) specification clause was detected.",
        "合同未要求列明辅材/主材的品牌、具体型号及板材环保等级（ENF/E0）。",
        "合約未列明材料品牌、型號同環保等級。",
        "使用材料のメーカー・型番・環境等級の特定条項が見当たりません。",
      ),
      question: tr(
        "Attach a signed material schedule locking wire, PPR pipe, waterproofing, putty, paint, and board brand + model before work starts.",
        "签约前附上《主辅材品牌型号清单》（覆盖电线、水管、防水、腻子、乳胶漆、板材），进场须拍照核验再施工。",
        "簽約前附《主輔材品牌型號表》，材料進場先驗貨後施工。",
        "電線・配管・防水材・塗料・ボードのメーカーと品番一覧を別紙添付し、搬入検収を条件にしてください。",
      ),
    });
  } else {
    checks.push({
      id: "materials_ok",
      category: "materials",
      status: "pass",
      title: tr("Material brand/model specs referenced", "已约定材料品牌与型号规格", "已約定材料品牌與型號", "材料メーカー・品番指定あり"),
      finding: tr(
        "Brand/model/grade specifications are referenced without an open-ended substitution clause.",
        "合同已提及品牌型号/环保等级要求，且未发现「同档次随意替换」漏洞。",
        "合約已列明品牌型號要求。",
        "材料のメーカー・仕様指定があり、曖昧な代替条項は見当たりません。",
      ),
      question: tr(
        "Inspect material batches on site when delivered and photograph packaging labels.",
        "材料进场时核对防伪码与批次号并拍照留档。",
        "材料進場時核對包裝標籤並影相留底。",
        "現場搬入時に型番ラベルを写真記録してください。",
      ),
    });
  }

  // 5. Delay penalty & symmetry
  if (!delayPenaltyMentioned) {
    checks.push({
      id: "delay_missing",
      category: "delay",
      status: ownerPenaltyMentioned ? "risk" : "warn",
      threshold: "0.05–0.1% / day",
      title: tr(
        ownerPenaltyMentioned ? "Asymmetric delay penalty (only penalizes owner)" : "No contractor delay penalty specified",
        ownerPenaltyMentioned ? "违约不对等（只罚业主逾期付款，不罚延期交房）" : "未写明工期延误违约金",
        ownerPenaltyMentioned ? "違約唔對等（只罰業主唔罰延誤）" : "未寫明工期延誤違約金",
        ownerPenaltyMentioned ? "不公平な遅延条項（施主側のみ罰則）" : "工期遅延の違約金記載なし",
      ),
      finding: tr(
        ownerPenaltyMentioned
          ? "The contract penalizes late owner payments but sets no liquidated damages for contractor delays."
          : "No daily liquidated damages or completion-date penalty for contractor delay was found.",
        ownerPenaltyMentioned
          ? "合同写了对业主逾期付款的违约金，却没有对装修方工期延误的按日赔偿条款。"
          : "合同未明确约定固定竣工日期及装修方延误的按日违约金。",
        ownerPenaltyMentioned
          ? "合約只寫業主逾期付款罰則，冇寫裝修公司延誤賠償。"
          : "合約未明確完工日期及延誤按日賠償。",
        ownerPenaltyMentioned
          ? "施主の支払遅延には罰則がある一方、施工側の工期遅延に対する違約金がありません。"
          : "施工側の工期遅延に対する日額違約金が明記されていません。",
      ),
      question: tr(
        "Add a calendar completion date and mutual daily liquidated damages (typically 0.05%–0.1% of contract value per day of contractor delay).",
        "补充明确竣工日期，并约定因施工方原因延误按合同总价 0.05%–0.1%/天（或固定金额/天）支付违约金。",
        "補充明確完工日，約定延誤按每日 0.05%–0.1% 計算違約金。",
        "完成予定日と施工側遅延時の日額違約金（請負額の 0.05〜0.1%/日等）を双方対等に明記してください。",
      ),
    });
  } else {
    checks.push({
      id: "delay_ok",
      category: "delay",
      status: "pass",
      title: tr("Delay penalty clause present", "已约定工期延误违约金", "已約定工期延誤違約金", "工期遅延の違約金条項あり"),
      finding: tr(
        "Contractor delay liquidated damages / completion penalty is present.",
        "合同已包含工期延误违约责任条款。",
        "合約已包含工期延誤賠償條款。",
        "工期遅延に関する違約金条項が含まれています。",
      ),
      question: tr(
        "Confirm the penalty applies per calendar day (not only working days) and clarifies what counts as an approved extension.",
        "确认按自然日计算，并明确仅书面签字的工期顺延单才可免责。",
        "確認按自然日計，只有書面簽字順延先可免責。",
        "暦日計算か営業日計算か、および免責となる延長条件を確認してください。",
      ),
    });
  }

  // 6. Unauthorized subcontracting
  if (!bansUnauthorizedSubcontract) {
    checks.push({
      id: "subcontract_missing",
      category: "subcontract",
      status: "warn",
      title: tr("No restriction on unauthorized subcontracting", "未禁止擅自转包/违法分包", "未禁止擅自轉包／分包", "無断再委託（丸投げ）禁止条項なし"),
      finding: tr(
        "The contract does not restrict the contractor from subletting the job to unvetted third-party crews.",
        "合同未约定禁止转包，容易出现项目经理层层转包导致工艺失控或维权推诿。",
        "合約未禁止擅自轉包，容易出現層層分包、品質失控。",
        "無断での下請け丸投げを制限する条項がありません。",
      ),
      question: tr(
        market === "SG"
          ? "Confirm who supervises the site daily and that licensed trades (LEW/PUB plumber) are named in the contract."
          : "Add a clause banning unauthorized subcontracting and naming the dedicated site supervisor.",
        market === "SG"
          ? "确认现场项目经理姓名，并写明持牌电工（LEW）与水工由主承包商负全责。"
          : "补充条款：不得擅自将工程整体转包给第三方，写明固定项目经理及到场巡检频次。",
        "補充不得擅自轉包，並寫明固定項目經理負責現場監工。",
        "無断一括再委託の禁止と、現場監督者の明記を追記してください。",
      ),
    });
  } else {
    checks.push({
      id: "subcontract_ok",
      category: "subcontract",
      status: "pass",
      title: tr("Subcontracting restricted", "已约束转包责任", "已約束轉包責任", "再委託制限あり"),
      finding: tr(
        "Contract restricts unauthorized subcontracting.",
        "合同已限制擅自转包。",
        "合約已限制擅自轉包。",
        "無断再委託の制限条項があります。",
      ),
      question: tr(
        "Record the site supervisor's name and phone number in the contract appendix.",
        "在附件中写明现场负责人姓名与联系方式。",
        "喺附件寫明現場負責人姓名同電話。",
        "現場責任者の氏名と連絡先を別紙に記載してください。",
      ),
    });
  }

  // 7. Itemized BOQ & drawings attached
  if (!hasItemizedBoq) {
    checks.push({
      id: "boq_missing",
      category: "boq",
      status: "warn",
      title: tr("Itemized BOQ & drawings not bound as attachments", "未约定明细报价单与施工图为合同附件", "未約定明細報價單與圖紙為附件", "内訳明細・図面の添付明記なし"),
      finding: tr(
        "Contract does not state that the itemized quotation and dimensioned drawings are legally binding schedules.",
        "合同未声明将《工程明细报价单》和确认版《施工图纸》作为具有同等法律效力的附件。",
        "合約未寫明《明細報價單》同《施工圖》係具法律效力嘅附件。",
        "詳細な内訳見積書と図面が契約の一部（別紙）であることが明記されていません。",
      ),
      question: tr(
        "Bind the itemized BOQ, material schedule, and signed floor/MEP drawings as numbered contract appendices.",
        "把逐项核对过的明细报价单、材料表和施工图编号作为合同附件一并签字盖章。",
        "將核對過嘅明細報價單同施工圖作為合約附件一齊簽名蓋章。",
        "内訳明細書・仕様書・図面を契約書別紙として綴じ込み、双方押印してください。",
      ),
    });
  } else {
    checks.push({
      id: "boq_ok",
      category: "boq",
      status: "pass",
      title: tr("Itemized BOQ / drawings referenced", "已关联报价明细/施工图附件", "已關聯報價明細與圖紙附件", "内訳明細・図面の添付記載あり"),
      finding: tr(
        "Itemized BOQ / drawings are referenced as contract schedules.",
        "合同已将明细报价单或施工图作为附件。",
        "合約已列明報價單／施工圖為附件。",
        "内訳明細や図面の添付が明記されています。",
      ),
      question: tr(
        "Initial every page of the attached BOQ so line specs cannot be swapped later.",
        "附件每一页骑缝签字，防止后期调换页码或单价。",
        "附件每頁簽名或蓋騎縫章。",
        "別紙明細の全ページに割り印またはイニシャルを記入してください。",
      ),
    });
  }

  // Score calculation (deterministic: start at 100, deduct 20 per risk, 10 per warn/missing)
  let score = 100;
  for (const c of checks) {
    if (c.status === "risk") score -= 20;
    else if (c.status === "warn" || c.status === "missing") score -= 10;
  }
  score = Math.max(0, Math.min(100, score));
  const riskCount = checks.filter((c) => c.status === "risk").length;
  const warnCount = checks.filter((c) => c.status === "warn" || c.status === "missing").length;
  const riskLevel: ContractAuditResult["riskLevel"] =
    riskCount >= 2 || score < 50 ? "high" : riskCount >= 1 || score < 80 ? "medium" : "low";

  const summary: I18n = tr(
    `Contract safety score: ${score}/100 (${riskLevel.toUpperCase()} risk) — ${riskCount} high-risk clause(s), ${warnCount} caution/missing item(s). Review the suggested amendments before signing.`,
    `合同风控评分：${score}/100（${riskLevel === "high" ? "高风险" : riskLevel === "medium" ? "中风险" : "较低风险"}）— 发现 ${riskCount} 处高风险项、${warnCount} 处需补强/缺失条款，建议签约前先补充书面约定。`,
    `合約風控評分：${score}/100（${riskLevel === "high" ? "高風險" : riskLevel === "medium" ? "中風險" : "較低風險"}）— 發現 ${riskCount} 項高風險、${warnCount} 項待補強條款，建議簽約前先寫清。`,
    `契約リスク評価：${score}/100（リスク${riskLevel === "high" ? "高" : riskLevel === "medium" ? "中" : "低"}）— 高リスク ${riskCount} 件、要注意・未記載 ${warnCount} 件。契約前に修正案を確認してください。`,
  );

  return {
    score,
    riskLevel,
    summary,
    checks,
    extracted: {
      upfrontPct,
      finalRetentionPct,
      variationCapPct,
      warrantyYears,
      waterproofWarrantyYears,
      delayPenaltyMentioned,
      ownerPenaltyMentioned,
      hasBrandSpecLock,
      allowsEquivalentSub,
      hasItemizedBoq,
      bansUnauthorizedSubcontract,
    },
    explain: [
      summary,
      tr(
        "Thresholds checked: deposit ≤ 35%, handover retention ≥ 5–10%, variation cap ≤ 5–8% with written sign-off, warranty ≥ 2 yr general / ≥ 5 yr waterproofing, exact brand/SKU lock, mutual delay damages.",
        "核验基准：首付 ≤ 35%、竣工尾款 ≥ 5–10%、非业主增项上限 ≤ 5–8% 且须书面确认、基础保修 ≥ 2 年 / 防水 ≥ 5 年、品牌型号环保等级写死、工期延误对等违约金。",
        "核驗基準：首期 ≤ 35%、竣工尾數 ≥ 5–10%、增項上限 ≤ 5–8% 並書面確認、基礎保養 ≥ 2 年 / 防水 ≥ 5 年、品牌型號寫死、工期延誤對等賠償。",
        "チェック基準：着手金35%以下、引渡し残金5〜10%以上、追加上限5〜8%＋書面承認、一般保証2年／防水5年以上、品番特定、対等な遅延違約金。",
      ),
    ],
  };
}

export const SAMPLE_CONTRACT_TEXT = `Renovation Agreement — ABC Interior Works
1. Payment Schedule: 55% deposit upon signing, 45% prior to handover (100% before handover).
2. Materials: Contractor will supply standard piping, cables and boards of equivalent brand / similar grade as available.
3. Variations: Additional works on site will be billed at actual site measurement.
4. Late Payment: Owner pays 1.5% monthly late payment interest if any invoice is overdue.`;
