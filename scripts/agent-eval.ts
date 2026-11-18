// 智能体回归测试：用真实大模型跑 5 条典型指令，统计工具调用成功率、摆放数量、预算和回复。
// 需要 .env.local 里的 LLM_API_KEY（任意 OpenAI 兼容接口）。
//   npx tsx --env-file=.env.local scripts/agent-eval.ts            # 默认不调用知乎（省额度）
//   npx tsx --env-file=.env.local scripts/agent-eval.ts --zhihu    # 连知乎经验一起测
import { createDesign, saveDesign } from "../src/lib/home/store";
import { runAgent } from "../src/lib/agent/agent";
import { report } from "../src/lib/home/budget";
import type { AgentEvent } from "../src/lib/home/types";

const TURNS: { say: string; expect: string[] }[] = [
  { say: "We're a couple in Singapore, just got our HDB 4-room. Japandi style, about SGD 6,000 for the living room and master bedroom.", expect: ["place_item", "get_budget"] },
  { say: "Swap the sofa for something cheaper.", expect: ["replace_item"] },
  { say: "I work from home — please add a desk and chair in Bedroom 2.", expect: ["place_item"] },
  { say: "We're a bit over budget. What are our options?", expect: ["compare_plans"] },
  { say: "Can we use the floor lamp in Singapore as is? Any delivery problems?", expect: ["get_budget"] },
];

async function main() {
  if (!process.env.LLM_API_KEY && !process.env.DEEPSEEK_API_KEY) {
    console.error("缺少 LLM_API_KEY：请在 .env.local 填写后用 `npx tsx --env-file=.env.local scripts/agent-eval.ts` 运行。");
    process.exit(2);
  }
  const zhihu = process.argv.includes("--zhihu");
  let d = await createDesign("SG", "en", "sg-hdb-4rm");
  let calls = 0;
  let fails = 0;
  let passed = 0;
  for (const [i, turn] of TURNS.entries()) {
    const used: string[] = [];
    const failures: string[] = [];
    const t0 = Date.now();
    let text = "";
    try {
      d = await runAgent(
        d,
        turn.say,
        (e: AgentEvent) => {
          if (e.type === "tool") {
            calls++;
            if (!e.ok) fails++;
            used.push(`${e.ok ? "✓" : "✗"}${e.name}`);
            if (!e.ok) failures.push(`${e.name}: ${e.summary}`);
          }
          if (e.type === "text") text = e.content;
        },
        { zhihu },
      );
    } catch (e) {
      text = `ERROR ${(e as Error).message}`;
    }
    const names = used.map((u) => u.slice(1));
    let ok = turn.expect.every((x) => names.includes(x)) && text.length > 0 && !text.startsWith("ERROR");
    // 开启知乎时：出完方案后至少 2 条知乎引用，其中 1 条讲海运 / 货代
    if (zhihu && i === 0) {
      const freight = d.notes.some((n) => /海运|货代|拼柜|拼箱|物流|运输|搬家|清关|出口/.test(n.query));
      console.log(`   zhihu notes: ${d.notes.length} (${d.notes.map((n) => "@" + n.author).join(", ")}), freight: ${freight}`);
      ok = ok && d.notes.length >= 2 && freight;
    }
    if (ok) passed++;
    const b = report(d).budget;
    console.log(`\n#${i + 1} ${ok ? "PASS" : "FAIL"} (${((Date.now() - t0) / 1000).toFixed(1)}s) — ${turn.say}`);
    console.log(`   tools: ${used.join(" ")}`);
    if (failures.length) console.log(`   failed: ${failures.join(" | ")}`);
    console.log(`   items: ${d.placements.length} · total ${b.currency} ${b.totalLocal}`);
    console.log(`   reply: ${text.replace(/\s+/g, " ").slice(0, 240)}`);
  }
  await saveDesign(d);
  console.log(`\n结果：${passed}/${TURNS.length} 条通过；工具调用 ${calls} 次，失败 ${fails} 次（成功率 ${calls ? Math.round(((calls - fails) / calls) * 100) : 0}%）。设计 id：${d.id}`);
  process.exit(passed === TURNS.length ? 0 : 1);
}
main();
