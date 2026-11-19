// 知乎开放平台访问层。
// 有 ZHIHU_ACCESS_SECRET 时直接走 HTTP API；否则回退到本机已登录的 zhihu-cli（凭证在系统钥匙串里），
// 方便本地开发时不必把 Access Secret 写进文件。
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const BASE = "https://developer.zhihu.com";

export type SearchItem = {
  Title: string;
  ContentType: string;
  ContentID: string;
  ContentText: string;
  Url: string;
  CommentCount: number;
  VoteUpCount: number;
  AuthorName: string;
  AuthorAvatar: string;
  AuthorBadgeText: string;
  EditTime: number;
  AuthorityLevel: string;
};

export type HotItem = { Title: string; Url: string; ThumbnailUrl: string; Summary: string };

type Envelope<T> = { Code: number; Message: string; Data: T };

function secret(): string | undefined {
  return process.env.ZHIHU_ACCESS_SECRET?.trim() || undefined;
}

function cliPath(): string | undefined {
  if (process.env.ZHIHU_CLI) return process.env.ZHIHU_CLI;
  const guess =
    process.platform === "darwin"
      ? path.join(os.homedir(), "Library/Application Support/zhihu-cli/current/zhihu-cli")
      : path.join(os.homedir(), ".local/share/zhihu-cli/current/zhihu-cli");
  return fs.existsSync(guess) ? guess : undefined;
}

export function backend(): "http" | "cli" | "none" {
  if (secret()) return "http";
  if (cliPath()) return "cli";
  return "none";
}

function headers(): Record<string, string> {
  return {
    Authorization: `Bearer ${secret()}`,
    "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
    "Content-Type": "application/json",
  };
}

function runCli(args: string[], timeoutMs = 240_000): Promise<string> {
  const bin = cliPath();
  if (!bin) throw new Error("没有配置 ZHIHU_ACCESS_SECRET，也没找到本机 zhihu-cli");
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error("zhihu-cli 超时"));
    }, timeoutMs);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`zhihu-cli 退出码 ${code}：${(err || out).slice(0, 300)}`));
    });
  });
}

function unwrap<T>(env: Envelope<T>, what: string): T {
  if (env.Code !== 0) throw new Error(`${what}失败：${env.Code} ${env.Message}`);
  return env.Data;
}

async function getJson<T>(p: string, query: Record<string, string | number>): Promise<Envelope<T>> {
  const qs = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]));
  const res = await fetch(`${BASE}${p}?${qs}`, { headers: headers(), cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${p}`);
  return res.json();
}

export async function hotList(limit = 20): Promise<HotItem[]> {
  const env =
    backend() === "http"
      ? await getJson<{ Items: HotItem[] }>("/api/v1/content/hot_list", { Limit: limit })
      : (JSON.parse(await runCli(["hot", "--limit", String(limit)])) as Envelope<{ Items: HotItem[] }>);
  return unwrap(env, "热榜").Items;
}

/** 开放平台有频率与并发限制（30001）：遇到就退避重试 */
async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const msg = (e as Error).message;
      if (i >= tries - 1 || !/30001|rate limit|频率/.test(msg)) throw e;
      await new Promise((r) => setTimeout(r, 1200 * (i + 1) + Math.random() * 400));
    }
  }
}

export async function zhihuSearch(query: string, count = 10): Promise<SearchItem[]> {
  return withRetry(() => zhihuSearchOnce(query, count));
}

async function zhihuSearchOnce(query: string, count: number): Promise<SearchItem[]> {
  const env =
    backend() === "http"
      ? await getJson<{ Items: SearchItem[] }>("/api/v1/content/zhihu_search", { Query: query, Count: count })
      : (JSON.parse(
          await runCli(["search", "zhihu", "--query", query, "--count", String(count)]),
        ) as Envelope<{ Items: SearchItem[] }>);
  return unwrap(env, "知乎搜索").Items ?? [];
}

export type ZhidaModel = "zhida-fast-1p5" | "zhida-thinking-1p5" | "zhida-agent";
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** 调用知乎直答，返回最终回答文本（不含 reasoning）。 */
export async function zhida(model: ZhidaModel, messages: ChatMessage[]): Promise<string> {
  // 偶尔会返回空内容：当作失败重试一次
  for (let i = 0; ; i++) {
    const out = await withRetry(() => zhidaOnce(model, messages));
    if (out.trim() || i >= 1) return out;
  }
}

async function zhidaOnce(model: ZhidaModel, messages: ChatMessage[]): Promise<string> {
  if (backend() === "http") {
    const res = await fetch(`${BASE}/v1/chat/completions`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ model, messages, stream: false }),
      cache: "no-store",
    });
    const body = await res.json();
    if (!res.ok || body.error) throw new Error(`直答失败：${body.error?.message ?? res.status}`);
    return body.choices?.[0]?.message?.content ?? "";
  }
  // CLI 只接受单条 query，把多轮消息拼成一段
  const query =
    messages.length === 1
      ? messages[0].content
      : messages.map((m) => `【${m.role === "assistant" ? "助手" : m.role === "system" ? "设定" : "用户"}】${m.content}`).join("\n\n");
  return runCli(["answer", "--model", model, "--query", query, "--stream", "--output", "text", "--timeout", "240s"]);
}

export type QuestionItem = { Title: string; Url: string };

/** 开放平台「适合回答的问题」（按话题推荐，需要 Access Secret 或已登录的 zhihu-cli） */
export async function questionRecommend(query: string, count = 10): Promise<QuestionItem[]> {
  return withRetry(async () => {
    const env =
      backend() === "http"
        ? await getJson<{ Items: QuestionItem[] }>("/api/v1/user/question_recommendations", { Query: query, Count: count })
        : (JSON.parse(await runCli(["question", "recommend", "--query", query, "--count", String(count)])) as Envelope<{ Items: QuestionItem[] }>);
    return unwrap(env, "问题推荐").Items ?? [];
  });
}
