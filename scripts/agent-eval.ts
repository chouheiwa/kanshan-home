// 智能体回归测试：用真实大模型跑 16 条典型指令（含整套对标、按房间限定、家庭画像、家庭成员），统计工具调用成功率、摆放数量、预算和回复。
// 需要 .env.local 里的 LLM_API_KEY（任意 OpenAI 兼容接口）。
//   npx tsx --env-file=.env.local scripts/agent-eval.ts            # 默认不调用知乎（省额度）
//   npx tsx --env-file=.env.local scripts/agent-eval.ts --zhihu    # 连知乎经验一起测
import { createDesign, saveDesign, updateDesign } from "../src/lib/home/store";
import { SAMPLE_RENO_QUOTE } from "../src/lib/home/renoQuote";
import { SAMPLE_FREIGHT_QUOTE } from "../src/lib/home/freightQuote";
import { runAgent } from "../src/lib/agent/agent";
import { report } from "../src/lib/home/budget";
import { findItem } from "../src/lib/home/catalog";
import type { AgentEvent, Design } from "../src/lib/home/types";

// expect：这一轮必须调用的工具；forbid：这一轮不应该调用的工具（防止答非所问、顺手乱改方案）
// 选中房间以外的家具一件都不能变
const untouched = (rooms: string[]) => (before: Design, after: Design) => {
  const outside = (d: Design) => JSON.stringify(d.placements.filter((p) => !rooms.includes(p.roomId)).map((p) => [p.uid, p.itemId, p.roomId, p.x, p.z]).sort());
  return outside(before) === outside(after);
};

const TURNS: { say: string; expect: string[]; forbid?: string[]; rooms?: string[]; check?: (before: Design, after: Design) => boolean }[] = [
  { say: "We're a couple in Singapore, just got our HDB 4-room. Japandi style, about SGD 6,000 for the living room and master bedroom.", expect: ["place_item|place_items", "get_budget"] },
  { say: "Swap the sofa for something cheaper.", expect: ["replace_item"] },
  { say: "I work from home — please add a desk and chair in Bedroom 2.", expect: ["place_item|place_items"] },
  { say: "We're a bit over budget. What are our options?", expect: ["compare_plans"] },
  { say: "Can we use the floor lamp in Singapore as is? Any delivery problems?", expect: ["get_budget"] },
  { say: "We collect our keys on 2027-03-01. When is the latest we must order?", expect: ["set_move_in"] },
  { say: "Please fit the whole plan under SGD 5,500.", expect: ["fit_budget"] },
  { say: "Four households in our BTO project are furnishing at the same time. Would sharing a container save us money?", expect: ["pool_estimate"] },
  { say: "I saw a Castlery 3-seater sofa with oak legs, about 210 cm wide, for S$1,899. Can a factory make something similar for less?", expect: ["find_similar"] },
  { say: "What did other households in our estate pick? Anything popular we should consider?", expect: ["estate_insights"], forbid: ["place_item", "replace_item", "remove_item"] },
  { say: `Our renovation contractor sent this electrical quotation. Is it reasonable?\n${SAMPLE_RENO_QUOTE}`, expect: ["review_reno_quote"], forbid: ["place_item", "replace_item", "remove_item", "move_item"] },
  { say: "Here's our Castlery cart:\n- Mori 3-seater sofa, oak legs, linen, 210cm — S$1,899\n- Round oak coffee table 90cm — S$459\n- Slatted walnut TV console 195cm — S$799\n- Wishbone dining chair ×4 — S$1,196\nCan we furnish the same set from China for less?", expect: ["match_set"], forbid: ["place_item", "replace_item", "remove_item"] },
  {
    say: "Just this room: make it feel more luxurious — swap the bed for a nicer one.", rooms: ["master"], expect: ["replace_item"],
    check: (a, b) => untouched(["master"])(a, b) && JSON.stringify(a.placements) !== JSON.stringify(b.placements),
  },
  {
    say: "There are 8 of us living here and we often host 12 for dinner. We sit on the floor a lot, and the family has about 60 pairs of shoes.", expect: ["set_household"],
    check: (_a, b) => b.household?.people === 8 && b.household?.guests === 12 && b.household?.floorSeating === true && b.household?.shoes === 60,
  },
  {
    say: "Actually my parents will move in with us: both are over 70 and my dad uses a walker; they'll take Bedroom 3. We also have a baby on the way and a cat. Please make the home work for them.", expect: ["set_household"],
    check: (_a, b) => {
      const ms = b.household?.members ?? [];
      return ms.filter((m) => m.age === "senior").length === 2 && ms.some((m) => m.mobility === "walker" && m.roomId === "bed3") && (b.household?.cats ?? 0) >= 1
        && b.placements.some((p) => (findItem(p.itemId)?.seatH ?? 0) >= 0.45 && p.roomId === "bed3" && findItem(p.itemId)?.shape === "bed");
    },
  },
  {
    say: "Set up a floor-seating corner here with a low table and cushions, and a bigger dining table for the family.", rooms: ["living"], expect: ["place_item|place_items"],
    check: (a, b) => untouched(["living"])(a, b) && b.placements.some((p) => ["floor_table", "floor_cushion"].includes(findItem(p.itemId)?.category ?? "")),
  },
  {
    say: `Our sea-freight forwarder sent this warehouse CBM bill. Does it look fair?\n${SAMPLE_FREIGHT_QUOTE}`,
    expect: ["review_freight_quote"],
    forbid: ["place_item", "place_items", "replace_item", "remove_item", "move_item"],
    check: (_a, b) => (b.freightQuotes?.length ?? 0) >= 1,
  },
];

async function main() {
  if (!process.env.LLM_API_KEY && !process.env.DEEPSEEK_API_KEY) {
    console.error("缺少 LLM_API_KEY：请在 .env.local 填写后用 `npx tsx --env-file=.env.local scripts/agent-eval.ts` 运行。");
    process.exit(2);
  }
  const zhihu = process.argv.includes("--zhihu");
  let d = await createDesign("SG", "en", "sg-hdb-4rm");
  // 放进示例楼盘，测 estate_insights
  d = (await updateDesign(d.id, (x) => ({ ...x, estateId: "sg-tengah-a", project: "Tengah Sample BTO A" })))!;
  let calls = 0;
  let fails = 0;
  let passed = 0;
  for (const [i, turn] of TURNS.entries()) {
    const used: string[] = [];
    const failures: string[] = [];
    const t0 = Date.now();
    let text = "";
    const before = d;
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
        { zhihu, rooms: turn.rooms },
      );
    } catch (e) {
      text = `ERROR ${(e as Error).message}`;
    }
    const names = used.map((u) => u.slice(1));
    const forbidden = (turn.forbid ?? []).filter((x) => names.includes(x));
    if (forbidden.length) failures.push(`should not call: ${forbidden.join(", ")}`);
    // 批量摆放 place_items 和单件 place_item 是同一件事（系统提示要求优先用批量）
    const called = (x: string) => x.split("|").some((alt) => names.includes(alt) || (alt === "place_item" && names.includes("place_items")));
    let ok = turn.expect.every(called) && !forbidden.length && text.length > 0 && !text.startsWith("ERROR") && (!turn.check || turn.check(before, d));
    // 开启知乎时：出完方案后至少 2 条知乎引用，其中 1 条讲海运 / 货代
    if (zhihu && i === 0) {
      const freight = d.notes.some((n) => /海运|货代|拼柜|拼箱|物流|运输|搬家|清关|出口/.test(n.query));
      console.log(`   zhihu notes: ${d.notes.length} (${d.notes.map((n) => "@" + n.author).join(", ")}), freight: ${freight}`);
      ok = ok && d.notes.length >= 2 && freight;
    }
    if (ok) passed++;
    const b = report(d).budget;
    console.log(`\n#${i + 1} ${ok ? "PASS" : "FAIL"} (${((Date.now() - t0) / 1000).toFixed(1)}s) — ${turn.rooms ? `[rooms: ${turn.rooms.join(", ")}] ` : ""}${turn.say}`);
    console.log(`   tools: ${used.join(" ")}`);
    if (failures.length) console.log(`   failed: ${failures.join(" | ")}`);
    console.log(`   items: ${d.placements.length} · total ${b.currency} ${b.totalLocal}`);
    console.log(`   reply: ${text.replace(/\s+/g, " ").slice(0, 240)}`);
    if (/\(checked by the system\)|（系统核算）|（系統核算）|（システム試算）/.test(text)) console.log("   price: added by the system (no get_budget after the last furniture change)");
  }
  await saveDesign(d);
  console.log(`\n结果：${passed}/${TURNS.length} 条通过；工具调用 ${calls} 次，失败 ${fails} 次（成功率 ${calls ? Math.round(((calls - fails) / calls) * 100) : 0}%）。设计 id：${d.id}`);
  process.exit(passed === TURNS.length ? 0 : 1);
}
main();
