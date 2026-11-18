// 報價單審閱：本機 OCR → 直答整理結構並逐項審閱 → 程序核算 → 知乎過來人佐證
import { spawn } from "node:child_process";
import path from "node:path";
import { zhida } from "./zhihu";
import { dumpRaw, extractJson } from "./json";
import { attachEvidence } from "./evidence";
import type { HkTip, Level, MathCheck, QuoteItem, Review, Risk } from "./types";

// ---------- OCR ----------

type OcrBox = { text: string; x: number; y: number; h: number };

/** macOS Vision 本機識別；按行聚合成「格 | 格 | 格」的文本，保留表格結構 */
export async function ocrImage(file: string): Promise<string> {
  const bin = path.join(process.cwd(), "scripts/ocr/ocr");
  const out = await new Promise<string>((resolve, reject) => {
    const p = spawn(bin, [file]);
    let buf = "";
    let err = "";
    p.stdout.on("data", (d) => (buf += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(buf) : reject(new Error(`文字識別失敗：${err || code}`))));
  });
  const boxes = JSON.parse(out) as OcrBox[];
  const lines: string[] = [];
  let cur: OcrBox[] = [];
  for (const b of boxes) {
    const last = cur[cur.length - 1];
    if (last && Math.abs(b.y - last.y) > Math.max(0.006, last.h * 0.6)) {
      lines.push(cur.map((x) => x.text).join(" | "));
      cur = [];
    }
    cur.push(b);
  }
  if (cur.length) lines.push(cur.map((x) => x.text).join(" | "));
  return lines.join("\n");
}

// ---------- 模型審閱 ----------

function buildPrompt(text: string): string {
  return `你是一位幫香港業主睇內地裝修報價單的老師傅，熟悉深圳、廣州、珠海、中山一帶的裝修行情和行規，也熟悉香港的裝修習慣。
下面是一張內地裝修公司報價單的文字（由手機拍照識別而來，可能有錯字：如「m*」「mi」是「㎡」，請自行糾正；「|」分隔表格的格子）。

任務：
1. 把報價單整理成結構化的項目列表（保留原序號、分部、單位、數量、單價、合價、備註，項目名稱和備註照原文抄（保留簡體）；「按實」「另計」等無法確定的數字填 null）。
2. 逐項審閱，給每項一個燈號：ok（合理）/ warn（要留意或問清楚）/ risk（很可能是坑或明顯不合理）。
   燈號要有區分度：價格在行情範圍內、寫法清楚的常規項目就給 ok（issue 留空），不要為了提醒而全部標 warn；
   warn 只留給確實有含糊或需要確認的地方，risk 只留給明顯的坑。一張普通報價單通常有相當比例的 ok。
   plain：用繁體中文、香港粵語口語，向香港業主解釋這項是做甚麼（≤40字，例如「即係…」）。
   issue：如有問題，用繁體粵語口語講清楚問題在哪（≤50字）；沒問題留空。
   常見的坑包括：按實際結算/按實/另計（無上限的增項）、計價方式不合理（例如水電按建築面積計而不是按米）、品牌型號含糊（「國標」「或同等品牌」）、
   工程量偏少或範圍不夠（例如淋浴區牆面防水高度）、環保等級偏低、雜費重複、管理費、首期款比例過高、不含稅、工期以「工作日」計等。
3. 歸納 3-6 個最重要的風險（risks），每個寫：
   title（繁體，≤16字）、why（繁體粵語口語，≤60字）、items（關聯序號）、
   ask（用普通話寫一句可以直接微信發給內地裝修公司的追問，禮貌但具體，≤60字）、
   query（用簡體中文寫 6-14 字的知乎搜索關鍵詞，用來找過來人踩坑經驗）。
4. 寫 2-4 條「香港 vs 內地」差異提示（tips）：topic、hk（香港做法）、mainland（內地做法）、tip（給業主的建議），都用繁體，各 ≤40字。
   例如面積計法（建築面積 vs 實用面積、平方米 vs 平方呎）、插座標準、付款習慣、驗收方式、保修等，只寫和這張單有關的。
5. summary：一句繁體粵語總結（≤50字）。
6. meta：公司名、地址、建築面積（㎡數字）、報價單寫的合計金額（數字）、付款方式、備註列表。這些都照報價單原文抄（保留簡體，只糾正識別錯字），不要加任何註解；單上沒有的留空。
不要編造報價單上沒有的項目和數字。不要檢索。

只輸出 JSON，不要 markdown 代碼塊：
{"meta":{"company":"","address":"","area":89,"stated_total":0,"payment":"","notes":[""]},
"items":[{"no":"1","section":"拆除工程","name":"","unit":"","qty":1,"price":0,"amount":0,"note":"","level":"ok|warn|risk","plain":"","issue":""}],
"risks":[{"level":"warn|risk","title":"","why":"","items":["1"],"ask":"","query":""}],
"tips":[{"topic":"","hk":"","mainland":"","tip":""}],
"summary":""}

報價單文字：
${text}`;
}

type Raw = {
  meta?: Partial<Review["meta"]>;
  items?: Partial<QuoteItem>[];
  risks?: Partial<Risk>[];
  tips?: Partial<HkTip>[];
  summary?: string;
};

const LEVELS: Level[] = ["ok", "warn", "risk"];
const num = (v: unknown): number | null => {
  if (typeof v === "number" && isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[,，元\s]/g, ""));
    return v.trim() && isFinite(n) ? n : null;
  }
  return null;
};

export function assemble(raw: Raw): Omit<Review, "id" | "createdAt" | "ocrText" | "image" | "math"> {
  const items: QuoteItem[] = (raw.items ?? [])
    .filter((x) => x.name)
    .map((x, i) => ({
      no: String(x.no ?? i + 1),
      section: x.section ?? "",
      name: x.name!,
      unit: x.unit ?? "",
      qty: num(x.qty),
      price: num(x.price),
      amount: num(x.amount),
      note: x.note ?? "",
      level: LEVELS.includes(x.level as Level) ? (x.level as Level) : "ok",
      plain: x.plain ?? "",
      issue: x.issue ?? "",
    }));
  if (items.length < 2) throw new Error("沒能從圖片裡讀出報價項目，請換一張清晰些的照片");
  const nos = new Set(items.map((x) => x.no));
  const risks: Risk[] = (raw.risks ?? [])
    .filter((r) => r.title && r.why)
    .map((r, i) => ({
      id: `R${i + 1}`,
      level: r.level === "risk" ? "risk" : "warn",
      title: r.title!,
      why: r.why!,
      items: (r.items ?? []).map(String).filter((n) => nos.has(n)),
      ask: r.ask ?? "",
      query: r.query ?? "",
    }));
  const m = raw.meta ?? {};
  return {
    meta: {
      company: m.company ?? "",
      address: m.address ?? "",
      area: num(m.area),
      stated_total: num(m.stated_total),
      payment: m.payment ?? "",
      notes: Array.isArray(m.notes) ? m.notes.filter(Boolean).map(String) : [],
    },
    items,
    risks,
    tips: (raw.tips ?? []).filter((t) => t.topic).map((t) => ({ topic: t.topic!, hk: t.hk ?? "", mainland: t.mainland ?? "", tip: t.tip ?? "" })),
    summary: raw.summary ?? "",
  };
}

// ---------- 確定性核算 ----------

const fmt = (n: number) => n.toLocaleString("zh-HK", { maximumFractionDigits: 2 });

/** 不靠模型：逐行數量×單價、管理費百分比、合計 */
export function checkMath(items: QuoteItem[], statedTotal: number | null): MathCheck[] {
  const out: MathCheck[] = [];
  const isFee = (x: QuoteItem) => x.unit.includes("%") || /管理費|管理费|稅金|税金/.test(x.name);
  let direct = 0;
  for (const x of items) {
    if (isFee(x)) continue;
    if (x.qty !== null && x.price !== null && x.amount !== null) {
      const expected = Math.round(x.qty * x.price * 100) / 100;
      if (Math.abs(expected - x.amount) > Math.max(1, x.amount * 0.005)) {
        out.push({ kind: "line", ref: x.no, stated: x.amount, expected, message: `第 ${x.no} 項：${x.qty} × ${fmt(x.price)} 應為 ${fmt(expected)}，單上寫 ${fmt(x.amount)}` });
      }
    }
    direct += x.amount ?? 0;
  }
  let fees = 0;
  for (const x of items.filter(isFee)) {
    if (x.unit.includes("%") && x.qty !== null && x.amount !== null) {
      const expected = Math.round(direct * x.qty) / 100;
      if (Math.abs(expected - x.amount) > Math.max(1, expected * 0.005)) {
        out.push({ kind: "fee", ref: x.no, stated: x.amount, expected, message: `第 ${x.no} 項「${x.name}」：直接費 ${fmt(direct)} × ${x.qty}% 應為 ${fmt(expected)}，單上寫 ${fmt(x.amount)}，多咗 ${fmt(x.amount - expected)}` });
      }
    }
    fees += x.amount ?? 0;
  }
  if (statedTotal !== null) {
    const expected = Math.round((direct + fees) * 100) / 100;
    if (Math.abs(expected - statedTotal) > 1) {
      out.push({ kind: "total", ref: "合計", stated: statedTotal, expected, message: `各項加埋係 ${fmt(expected)}，單上合計寫 ${fmt(statedTotal)}，相差 ${fmt(statedTotal - expected)}` });
    }
  }
  return out;
}

// ---------- 整條流程 ----------

export async function reviewQuote(
  input: { imagePath?: string; text?: string },
  step: (m: string) => void,
): Promise<Omit<Review, "id" | "createdAt" | "image">> {
  let ocrText = input.text?.trim() ?? "";
  if (input.imagePath) {
    step("正在本機識別報價單上的文字（不上傳圖片）…");
    ocrText = await ocrImage(input.imagePath);
    step(`識別出 ${ocrText.split("\n").length} 行文字`);
  }
  if (ocrText.length < 20) throw new Error("報價單內容太少，識別不到");

  step("看山師傅正在逐項睇單（約 30-60 秒）…");
  // 最多兩次：格式錯誤或質量不夠（風險點 < 3、冇總結）就重做，保留較好嘅一次
  const score = (p: ReturnType<typeof assemble>) => Math.min(p.risks.length, 6) + (p.summary ? 2 : 0) + Math.min(p.tips.length, 3);
  let parsed: ReturnType<typeof assemble> | undefined;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt =
      buildPrompt(ocrText) +
      (attempt ? "\n\n再次強調：只輸出一個 JSON 物件，第一個字元必須是 {；risks 要有 3-6 個，summary 不可留空。" : "");
    const raw = await zhida("zhida-thinking-1p5", [{ role: "user", content: prompt }]);
    try {
      const p = assemble(extractJson(raw) as Raw);
      if (!parsed || score(p) > score(parsed)) parsed = p;
      if (parsed.risks.length >= 3 && parsed.summary) break;
      step("睇得唔夠仔細，再睇一次…");
    } catch (e) {
      lastErr = e;
      await dumpRaw("review", raw);
      if (!attempt) step("格式唔啱，再整理一次…");
    }
  }
  if (!parsed) throw lastErr;

  const math = checkMath(parsed.items, parsed.meta.stated_total);
  const red = parsed.items.filter((x) => x.level === "risk").length;
  step(`共 ${parsed.items.length} 項，${red} 項紅燈，${parsed.risks.length} 個風險點` + (math.length ? `，計數有 ${math.length} 處對唔上` : "，計數無誤"));

  step("去知乎搵過來人踩坑經驗…");
  await attachEvidence(parsed.risks);
  const ok = parsed.risks.filter((r) => r.evidence?.verified).length;
  step(`${ok} 個風險點搵到知乎過來人原話（已逐字核對）`);

  return { ...parsed, math, ocrText };
}
