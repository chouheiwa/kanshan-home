// ---------- 知乎过来人经验 ----------

/** 一篇知乎回答（开放平台返回的摘录） */
export type Source = {
  id: string; // A1, A2...
  title: string;
  url: string;
  author: string;
  badge: string;
  votes: number;
  text: string;
};

/** 支撑某个风险点的知乎原话，quote 已在原文中逐字核对 */
export type Evidence = {
  source: Source;
  quote: string;
  verified: boolean;
};

// ---------- 报价单 ----------

export type Level = "ok" | "warn" | "risk"; // 绿 / 黄 / 红

export type QuoteItem = {
  no: string;
  section: string;
  name: string;
  unit: string;
  qty: number | null; // 「按实」等无法确定时为 null
  price: number | null;
  amount: number | null;
  note: string;
  // 模型的审阅
  level: Level;
  plain: string; // 繁體、粵語口語的白話解釋
  issue: string; // 繁體：問題在哪（沒有問題時為空）
};

export type Risk = {
  id: string; // R1...
  level: Level;
  title: string; // 繁體，≤16 字
  why: string; // 繁體粵語口語：點解係坑
  items: string[]; // 關聯的序號
  ask: string; // 普通話：可以直接發給內地裝修公司/師傅的追問
  query: string; // 用來在知乎搜索過來人經驗的關鍵詞
  evidence?: Evidence;
};

/** 程序做的確定性核算（不靠模型） */
export type MathCheck = {
  kind: "line" | "fee" | "total";
  ref: string; // 序號或「合計」
  stated: number;
  expected: number;
  message: string; // 繁體
};

/** 香港 vs 內地 的差異提示 */
export type HkTip = { topic: string; hk: string; mainland: string; tip: string };

export type Review = {
  id: string;
  createdAt: number;
  image?: string; // 上傳的原圖（相對 data/reviews/<id>/）
  ocrText: string;
  meta: {
    company: string;
    address: string;
    area: number | null; // ㎡
    stated_total: number | null;
    payment: string; // 付款方式原文
    notes: string[]; // 備註原文
  };
  items: QuoteItem[];
  math: MathCheck[];
  risks: Risk[];
  tips: HkTip[];
  summary: string; // 繁體粵語：一句話總結
};

export type ReviewEvent =
  | { type: "step"; message: string }
  | { type: "done"; id: string }
  | { type: "error"; message: string };
