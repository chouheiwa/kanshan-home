// 模拟的 OpenAI 兼容接口：按固定剧本返回工具调用，用来在没有大模型 key 时验证「对话 → 工具 → 3D 更新」整条链路。
// 不是智能体，不理解语义，只做冒烟测试。
//   npx tsx scripts/mock-llm.ts            # 监听 4010
//   LLM_BASE_URL=http://localhost:4010/v1 LLM_API_KEY=mock npm run dev
import http from "node:http";

type M = { role: string; content: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[]; tool_call_id?: string };

let n = 0;
const call = (name: string, args: object) => ({ id: `call_${++n}`, type: "function", function: { name, arguments: JSON.stringify(args) } });

function reply(msgs: M[]) {
  const lastUser = msgs.map((m) => m.role).lastIndexOf("user");
  const user = String(msgs[lastUser].content ?? "").toLowerCase();
  const after = msgs.slice(lastUser + 1);
  const step = after.filter((m) => m.role === "assistant").length;
  const tools = after.filter((m) => m.role === "tool").map((m) => JSON.parse(m.content ?? "{}"));
  const uidOf = (k: number) => tools[k]?.uid as string | undefined;

  if (/cheaper|option|over budget|便宜|預算/.test(user)) {
    if (step === 0) return { tool_calls: [call("compare_plans", {})] };
    const v = tools[0]?.variants ?? [];
    return { content: `Here are two options with the same layout:\n- **Budget**: ${v[0]?.currency} ${v[0]?.total_local}\n- **Premium**: ${v[1]?.currency} ${v[1]?.total_local}\n\nUse "Use this" in the Compare plans panel to apply one. (mock reply)` };
  }
  if (step === 0) return { tool_calls: [call("get_floorplan", {})] };
  const fp = tools[0];
  const living = fp?.rooms?.find((r: { type: string }) => r.type === "living")?.room_id;
  const bed = fp?.rooms?.find((r: { type: string }) => r.type === "bedroom")?.room_id;
  if (step === 1) return { tool_calls: [call("place_item", { item_id: "SOF-JP-3", room_id: living })] };
  if (step === 2) return { tool_calls: [call("place_item", { item_id: "RUG-WOOL-2x3", room_id: living, near_uid: uidOf(1) }), call("place_item", { item_id: "TBL-COF-OAK", room_id: living, near_uid: uidOf(1) })] };
  if (step === 3) return { tool_calls: [call("place_item", { item_id: "BED-Q-OAK", room_id: bed })] };
  if (step === 4) return { tool_calls: [call("place_item", { item_id: "NS-OAK", room_id: bed, near_uid: uidOf(4) }), call("get_budget", {})] };
  const b = tools[tools.length - 1];
  return { content: `Placed a Japandi sofa set in the living room and a queen bed in the master bedroom.\n- Landed cost: ${b?.currency} ${b?.totalLocal} (sample estimate)\n- Lead time: ${b?.leadDays} + ${b?.shipDays} days\n\n(mock reply)` };
}

http
  .createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
      return;
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const { messages } = JSON.parse(body || "{}");
      const m = reply(messages ?? []);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: m.content ?? null, tool_calls: m.tool_calls } }] }));
    });
  })
  .listen(Number(process.env.PORT ?? 4010), () => console.log("mock LLM on", process.env.PORT ?? 4010));
