// 货代 / 集运仓海运报价与入仓体积（CBM）核对（纯计算，前后端共用，不靠模型做算术）。
// 针对新加坡等海外业主最常见的海运痛点：虚报体积、合计不符、隐形收费（GST / 步梯 / 拆木架清运 / 未免熏蒸）。
import { findMarket } from "./markets";
import type { I18n } from "./types";

export type FreightLine = {
  text: string;
  cbm?: number;
  unitPrice?: number;
  amount?: number;
  currency?: string;
};

export type FreightQuote = {
  id: string;
  createdAt: number;
  parser: "llm" | "rules";
  company?: string;
  currency: string;
  quotedCbm?: number;
  ratePerCbm?: number;
  lines: FreightLine[];
  statedTotal?: number;
  text: string;
};

export type FreightIssue = { level: "risk" | "warn" | "info"; message: I18n };

export type FreightReview = {
  currency: string;
  planCbm: number;
  quotedCbm?: number;
  cbmDiffPct?: number;
  sum: number;
  statedTotal?: number;
  issues: FreightIssue[];
  cbmFollowupCN?: string;
};

/** 新加坡海运典型踩坑示例单：虚报体积（9.8 vs ~6.5 m³）、合计多写、未含 GST、只送到楼下、未写拆木架清运与免熏蒸夹板 */
export const SAMPLE_FREIGHT_QUOTE = `顺达国际海运新加坡专线 — 入仓对账单 #SD-202703
1. 家具海运拼箱（实测 9.8 方 @ ¥680/方） = ¥6,664
2. 佛山集运仓打木架加固（实木原木） 1 批 = ¥950
3. 出口报关及文件费 1 票 = ¥400
4. 新加坡派送至组屋楼下（Void Deck） = ¥600
合计：¥9,100（不含 9% GST，不含上楼及拆木架垃圾清理）`;

const num = (s?: string) => (s ? Number(s.replace(/,/g, "")) : undefined);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** 规则解析货代报价 / 入仓体积单（零模型依赖） */
export function parseFreightText(text: string): Omit<FreightQuote, "id" | "createdAt" | "parser" | "text"> {
  const rawLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const company = rawLines[0]?.slice(0, 80);
  const isSgd = /\b(?:SGD|S\$)\b/i.test(text) && !/[¥￥]|RMB|CNY/i.test(text);
  const currency = isSgd ? "SGD" : "CNY";

  let statedTotal: number | undefined;
  let quotedCbm: number | undefined;
  let ratePerCbm: number | undefined;
  const lines: FreightLine[] = [];

  for (const line of rawLines) {
    // 识别总计行
    const tot = line.match(/(?:合计|总计|總計|total|grand total)\s*[:：=]?\s*(?:S\$|SGD|CNY|RMB|[¥￥$])?\s*([0-9][0-9,]*(?:\.\d+)?)/i);
    if (tot && !/^\d+[.)、]/.test(line)) {
      statedTotal = num(tot[1]);
      continue;
    }
    // 识别体积与单方价
    const cbmM = line.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:cbm|m3|m³|立方米|立方|方)/i);
    const rateM = line.match(/(?:@|单价|單價)\s*(?:S\$|SGD|CNY|RMB|[¥￥$])?\s*([0-9][0-9,]*(?:\.\d+)?)\s*(?:\/\s*(?:cbm|m3|m³|方|立方))?/i);
    const amtM =
      line.match(/=\s*(?:S\$|SGD|CNY|RMB|[¥￥$])?\s*([0-9][0-9,]*(?:\.\d+)?)/) ??
      line.match(/(?:S\$|SGD|CNY|RMB|[¥￥$])\s*([0-9][0-9,]*(?:\.\d+)?)\s*$/);

    const cbm = num(cbmM?.[1]);
    const unitPrice = num(rateM?.[1]);
    const amount = num(amtM?.[1]);

    if (cbm && cbm > 0 && cbm < 200) {
      if (quotedCbm === undefined || /总体积|合计体积|实测|拼箱|海运|sea freight|total/i.test(line)) quotedCbm = cbm;
    }
    if (unitPrice && cbm && ratePerCbm === undefined) ratePerCbm = unitPrice;
    if (amount !== undefined || (cbm !== undefined && unitPrice !== undefined)) {
      lines.push({ text: line.slice(0, 160), cbm, unitPrice, amount: amount ?? (cbm && unitPrice ? r2(cbm * unitPrice) : undefined), currency });
    }
  }

  return { company, currency, quotedCbm, ratePerCbm, lines, statedTotal };
}

/** 核对货代报价：算术 + CBM 虚报检测 + 隐形收费检查 + 自动生成简体中文微信复核话术 */
export function reviewFreightQuote(q: FreightQuote, planCbm: number, marketCode: string): FreightReview {
  const m = findMarket(marketCode);
  const issues: FreightIssue[] = [];
  const sum = r2(q.lines.reduce((s, l) => s + (l.amount ?? (l.cbm && l.unitPrice ? l.cbm * l.unitPrice : 0)), 0));
  const cur = q.currency || "CNY";
  const text = q.text;

  // 1. 逐行算术与总计核对
  for (const l of q.lines) {
    if (l.cbm && l.unitPrice && l.amount !== undefined) {
      const calc = r2(l.cbm * l.unitPrice);
      if (Math.abs(calc - l.amount) > Math.max(2, calc * 0.01)) {
        issues.push({
          level: "risk",
          message: {
            en: `Line maths mismatch: "${l.text.slice(0, 48)}" — ${l.cbm} × ${l.unitPrice} = ${cur} ${calc}, but billed ${cur} ${l.amount}.`,
            "zh-Hans": `逐行算术不符：「${l.text.slice(0, 40)}」按 ${l.cbm} × ${l.unitPrice} 应为 ${cur} ${calc}，账单写了 ${cur} ${l.amount}。`,
            "zh-Hant": `逐行算術不符：「${l.text.slice(0, 40)}」按 ${l.cbm} × ${l.unitPrice} 應為 ${cur} ${calc}，賬單寫了 ${cur} ${l.amount}。`,
            ja: `明細の計算不一致：「${l.text.slice(0, 32)}」は ${cur} ${calc} のはずが ${cur} ${l.amount} と記載されています。`,
          },
        });
      }
    }
  }
  if (q.statedTotal !== undefined && sum > 0 && Math.abs(sum - q.statedTotal) > 2) {
    const diff = r2(q.statedTotal - sum);
    issues.push({
      level: "risk",
      message: {
        en: `Total doesn't match: lines add up to ${cur} ${sum.toLocaleString("en")}, but stated total is ${cur} ${q.statedTotal.toLocaleString("en")} (difference ${diff > 0 ? "+" : ""}${diff}).`,
        "zh-Hans": `合计不符：逐行相加为 ${cur} ${sum.toLocaleString("en")}，账单合计写了 ${cur} ${q.statedTotal.toLocaleString("en")}（差额 ${diff > 0 ? "+" : ""}${diff}）。`,
        "zh-Hant": `合計不符：逐行相加為 ${cur} ${sum.toLocaleString("en")}，賬單合計寫了 ${cur} ${q.statedTotal.toLocaleString("en")}（差額 ${diff > 0 ? "+" : ""}${diff}）。`,
        ja: `合計不一致：明細合計は ${cur} ${sum.toLocaleString("en")} ですが、記載合計は ${cur} ${q.statedTotal.toLocaleString("en")}（差額 ${diff > 0 ? "+" : ""}${diff}）です。`,
      },
    });
  }

  // 2. 体积（CBM）虚报检测：对比方案家具总包装体积（容差 +20% 考虑打木架）
  let cbmDiffPct: number | undefined;
  let cbmFollowupCN: string | undefined;
  if (q.quotedCbm && planCbm > 0) {
    cbmDiffPct = Math.round(((q.quotedCbm - planCbm) / planCbm) * 100);
    if (cbmDiffPct > 20) {
      const extraCbm = r2(q.quotedCbm - planCbm * 1.15);
      const estRate = q.ratePerCbm ?? (cur === "CNY" ? (m?.shipPerCbmCny ?? 900) : Math.round((m?.shipPerCbmCny ?? 900) * (m?.perCny ?? 0.18)));
      const estExtra = Math.max(0, Math.round(extraCbm * estRate));
      issues.push({
        level: "risk",
        message: {
          en: `Possible inflated CBM: forwarder billed ${q.quotedCbm} m³ vs ~${r2(planCbm)} m³ in your plan (+${cbmDiffPct}%, even allowing 15–20% for crating — roughly ${cur} ${estExtra.toLocaleString("en")} extra). Ask for tape-measure photos of every carton.`,
          "zh-Hans": `疑似虚报体积：货代按 ${q.quotedCbm} m³ 计费，你的方案家具理论包装约 ${r2(planCbm)} m³（偏高 +${cbmDiffPct}%，即便算上打木架也明显超标，多收约 ${cur} ${estExtra.toLocaleString("en")}）。请要求拍卷尺紧贴外箱的照片复核。`,
          "zh-Hant": `疑似虛報體積：貨代按 ${q.quotedCbm} m³ 計費，你的方案傢俱理論包裝約 ${r2(planCbm)} m³（偏高 +${cbmDiffPct}%，即便算上打木架也明顯超標，多收約 ${cur} ${estExtra.toLocaleString("en")}）。請要求拍捲尺緊貼外箱的照片複核。`,
          ja: `容積水増しの疑い：見積は ${q.quotedCbm} m³ ですが、プランの想定梱包容積は約 ${r2(planCbm)} m³（+${cbmDiffPct}%、約 ${cur} ${estExtra.toLocaleString("en")} 割高）。各箱のメジャー付き測定写真を求めてください。`,
        },
      });
      cbmFollowupCN = `你好，我核对了这批家具的出厂装箱体积，理论合计约 ${r2(planCbm)} 方（含木架预计不超过 ${r2(planCbm * 1.18)} 方），贵司对账单报的 ${q.quotedCbm} 方偏高较多。\n麻烦把每件/每箱货入仓时的【卷尺紧贴长、宽、高实测照片】和逐箱尺寸明细发我核对一下，我们按实测长×宽×高确认后再安排装柜付款，谢谢！`;
    } else if (cbmDiffPct > 10) {
      issues.push({
        level: "info",
        message: {
          en: `Billed volume (${q.quotedCbm} m³) is ${cbmDiffPct}% above plan estimate (~${r2(planCbm)} m³) — normal if heavy crating was added, still ask for the carton dimension sheet.`,
          "zh-Hans": `计费体积（${q.quotedCbm} m³）比方案估算（约 ${r2(planCbm)} m³）高 ${cbmDiffPct}%——如果打了厚木架属正常范围，仍建议要一份逐箱尺寸明细核对。`,
          "zh-Hant": `計費體積（${q.quotedCbm} m³）比方案估算（約 ${r2(planCbm)} m³）高 ${cbmDiffPct}%——如果打了厚木架屬正常範圍，仍建議要一份逐箱尺寸明細核對。`,
          ja: `請求容積（${q.quotedCbm} m³）は想定（約 ${r2(planCbm)} m³）より +${cbmDiffPct}% です。木枠込みなら許容範囲ですが、箱別寸法表を確認してください。`,
        },
      });
    }
  }

  // 3. 隐形收费盲区检查
  const excludesTax = /(?:不含|未含|另计|另算|excl(?:uding)?|plus|not included).{0,12}(?:GST|税|稅|tax|消费税)/i.test(text);
  const includesTax = /(?:含|包|incl(?:uding)?|DDP).{0,8}(?:GST|税|稅|tax|双清包税)/i.test(text);
  if (m && m.salesTax > 0 && (excludesTax || !includesTax)) {
    const pct = Math.round(m.salesTax * 100);
    issues.push({
      level: "warn",
      message: {
        en: `${m.name.en} ${pct}% GST / sales tax is ${excludesTax ? "explicitly excluded" : "not mentioned"} — confirm whether DDP includes tax or you will pay at customs.`,
        "zh-Hans": `${m.name["zh-Hans"]} ${pct}% 消费税（GST）${excludesTax ? "明确注明不含" : "未在报价中写明"}——下单前确认是否双清包税（DDP），避免到港临时补缴。`,
        "zh-Hant": `${m.name["zh-Hans"]} ${pct}% 消費税（GST）${excludesTax ? "明確註明不含" : "未在報價中寫明"}——下單前確認是否雙清包税（DDP），避免到港臨時補繳。`,
        ja: `${m.name.ja}の消費税・GST（${pct}%）が${excludesTax ? "除外されています" : "明記されていません"}。DDP込みか通関時別途払いか確認してください。`,
      },
    });
  }

  const curbOnly = /楼下|樓下|void deck|curb|ground floor|不含上楼|不含上樓|不含搬楼/i.test(text);
  const doorLift = /送货上门|送貨上門|进电梯|入屋|door[- ]?to[- ]?door|lift delivery|上楼/i.test(text) && !/不含上楼|不含上樓/i.test(text);
  if (curbOnly || !doorLift) {
    issues.push({
      level: "warn",
      message: {
        en: curbOnly
          ? "Quote only delivers to the void deck / curb — bringing heavy furniture up a BTO block can add S$150–400 in local mover or staircase fees."
          : "Delivery scope (door-to-door via lift vs void deck only, staircase / restricted-zone surcharges) is not stated — confirm in writing.",
        "zh-Hans": curbOnly
          ? "报价只送到楼下（Void Deck）——组屋/公寓搬大件上楼若临时找本地搬家或加收步梯费，往往要多花 S$150–400。"
          : "未写清是否「电梯送货入户」及是否含步梯费、公寓预约费——务必书面确认，避免派送现场坐地起价。",
        "zh-Hant": curbOnly
          ? "報價只送到樓下（Void Deck）——組屋/公寓搬大件上樓若臨時找本地搬家或加收步梯費，往往要多花 S$150–400。"
          : "未寫清是否「電梯送貨入戶」及是否含步梯費、公寓預約費——務必書面確認，避免派送現場坐地起價。",
        ja: curbOnly
          ? "建物下（ボイドデック）渡しのみです。部屋までの搬入・階段費で追加費用がかかるため要確認です。"
          : "エレベーター搬入・玄関内設置・階段追加料金の有無が未記載です。書面で確認してください。",
      },
    });
  }

  const noDisposal = /不含.{0,10}(?:拆木架|垃圾|清运|清運)|no disposal/i.test(text) || !/(?:拆木架|带走垃圾|帶走垃圾|清运|清運|unpack|disposal)/i.test(text);
  if (noDisposal) {
    issues.push({
      level: "warn",
      message: {
        en: "Wooden crate unpacking & bulky waste disposal not included — HDB general bins do not take large wooden crates; ask if the delivery crew removes them.",
        "zh-Hans": "未包含「拆木架并带走废木垃圾」——新加坡组屋普通垃圾槽不收大木架，自行叫清运常需 S$150–300，建议提前让派送队包拆包清。",
        "zh-Hant": "未包含「拆木架並帶走廢木垃圾」——新加坡組屋普通垃圾槽不收大木架，自行叫清運常需 S$150–300，建議提前讓派送隊包拆包清。",
        ja: "木枠の解体・廃材回収が含まれていません。HDBの一般ごみに出せないため、配送時に回収してもらえるか確認してください。",
      },
    });
  }

  const rawWoodCrate = /原木|生木/.test(text) && !/夹板|夾板|胶合板|膠合板|免熏蒸|ISPM|IPPC|plywood/i.test(text);
  if (rawWoodCrate) {
    issues.push({
      level: "risk",
      message: {
        en: "Solid/raw wood crating without ISPM-15 / IPPC stamp risks customs quarantine detention — ask for fumigation-free plywood crates instead.",
        "zh-Hans": "注明使用实木/原木打木架但未提 ISPM-15（IPPC）熏蒸章——极易被目的港海关扣留罚款，强烈建议改用「免熏蒸夹板（胶合板）」打木架。",
        "zh-Hant": "註明使用實木/原木打木架但未提 ISPM-15（IPPC）燻蒸章——極易被目的港海關扣留罰款，強烈建議改用「免燻蒸夾板（膠合板）」打木架。",
        ja: "無垢材の木枠で ISPM-15/IPPC 表示の記載がありません。検疫留置のリスクがあるため、燻蒸不要の合板木枠へ変更を依頼してください。",
      },
    });
  }

  return { currency: cur, planCbm: r2(planCbm), quotedCbm: q.quotedCbm, cbmDiffPct, sum, statedTotal: q.statedTotal, issues, cbmFollowupCN };
}
