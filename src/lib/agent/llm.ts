// 通用的 OpenAI 兼容 Chat Completions 客户端（支持工具调用）。
// 通过环境变量配置，默认指向 DeepSeek；换成百炼、Kimi、OpenRouter、本地 vLLM/Ollama 等只需改这三个变量。
//   LLM_BASE_URL  例如 https://api.deepseek.com 或 https://dashscope.aliyuncs.com/compatible-mode/v1
//   LLM_API_KEY
//   LLM_MODEL     例如 deepseek-chat / qwen-plus / moonshot-v1-32k

export type Msg =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export function llmConfig() {
  return {
    baseUrl: (process.env.LLM_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, ""),
    apiKey: process.env.LLM_API_KEY || process.env.DEEPSEEK_API_KEY || "",
    model: process.env.LLM_MODEL || "deepseek-chat",
  };
}

export type ChatOptions = { signal?: AbortSignal; timeoutMs?: number };

export async function chat(messages: Msg[], tools: ToolDef[], opts: ChatOptions = {}): Promise<{ content: string | null; tool_calls?: ToolCall[] }> {
  const c = llmConfig();
  if (!c.apiKey) throw new Error("没有配置 LLM_API_KEY（或 DEEPSEEK_API_KEY），请在 .env.local 里设置后重启");
  const url = /\/v\d+$/.test(c.baseUrl) || c.baseUrl.endsWith("/compatible-mode/v1") ? `${c.baseUrl}/chat/completions` : `${c.baseUrl}/v1/chat/completions`;
  const timeoutMs = opts.timeoutMs ?? (Number(process.env.LLM_TIMEOUT_MS) || 90_000);
  let lastErr = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (opts.signal?.aborted) throw new Error("Request cancelled.");
    const timer = AbortSignal.timeout(timeoutMs);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timer]) : timer;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${c.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(tools.length ? { model: c.model, messages, tools, tool_choice: "auto", temperature: 0.4 } : { model: c.model, messages, temperature: 0.4 }),
        signal,
      });
    } catch (e) {
      if (opts.signal?.aborted) throw new Error("Request cancelled.");
      lastErr = (e as Error).name === "TimeoutError" ? `timeout after ${Math.round(timeoutMs / 1000)}s` : (e as Error).message;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      break;
    }
    if (res.ok) {
      const body = await res.json();
      const m = body.choices?.[0]?.message ?? {};
      return { content: m.content ?? null, tool_calls: m.tool_calls?.length ? m.tool_calls : undefined };
    }
    lastErr = `${res.status} ${(await res.text()).slice(0, 300)}`;
    if (res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new Error(`模型调用失败：${lastErr}`);
}
