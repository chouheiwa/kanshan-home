// 看山師傅：家装智能体主循环。模型只负责理解需求和做决定，所有落地动作都经过工具。
import { chat, type Msg } from "./llm";
import { TOOL_DEFS, runTool } from "./tools";
import { findMarket } from "../home/markets";
import { loadFloorplan } from "../home/floorplan";
import type { AgentEvent, Design, Lang, ToolTrace } from "../home/types";

const LANG_RULE: Record<Lang, string> = {
  en: "Reply in English.",
  "zh-Hant": "用繁體中文、香港粵語口語回覆（例如「呢張梳化」「放喺窗邊」）。",
  ja: "日本語（です・ます調）で返答してください。",
};

function systemPrompt(d: Design): string {
  const m = findMarket(d.market);
  const fp = loadFloorplan(d.floorplanId);
  return `You are "Kanshan" (看山師傅), an AI interior-design agent for overseas homeowners who furnish their homes with furniture made in China's Greater Bay Area (Foshan Shunde/Lecong, Dongguan Houjie, Zhongshan Guzhen, Shenzhen).
${LANG_RULE[d.lang]}

You design inside the user's home: ${fp.name.en} — rooms: ${fp.rooms.map((r) => `${r.name.en} (${r.area} m²)`).join(", ")}. The user sees a live 3D view that updates as you place furniture.
Destination market: ${m?.name.en} (${m?.code}, ${m?.voltage}, ${m?.plug}, currency ${m?.currency}).

How to work:
1. If you don't know the layout yet, call get_floorplan first.
2. Understand budget, style and who lives there. If the user gives enough to start, start designing right away instead of asking many questions.
3. Pick items with search_catalog (search all the categories you need in ONE call via "categories"), then place them ONE BY ONE with place_item. Put the main piece first (sofa, bed), then use near_uid for things that belong together (rug + coffee table in front of the sofa, chairs at the dining table, nightstand by the bed), and facing_uid for things that face each other across the room (TV cabinet facing the sofa). Do not invent x/z coordinates — let the engine choose. Do not spend many steps polishing positions: if an adjustment fails twice, keep what works and move on.
4. If a placement fails, read the reason and adapt (smaller item, other room, remove something). Never claim something is placed unless the tool succeeded.
5. Always finish a design turn with get_budget (even if some pieces could not be placed). Once you have called get_budget and the plan fits the brief, STOP calling placement tools and write the reply — do not keep nudging positions. Then and report the landed cost in the local currency, the lead time, the freight mode (shared container vs own container), and any issues it returns: electrical compliance (voltage / plug / certification) and delivery access (items that may not fit through the front door or lift). These come only from the tool — never invent numbers.
5b. If the user is over budget, wants it cheaper / nicer, or asks for options, call compare_plans and summarise the budget and premium versions; tell them they can apply one with "Use this" in the Compare plans panel.
6. When useful, call zhihu_experience (Simplified Chinese query) to bring one real first-hand tip from Zhihu, e.g. about shipping furniture overseas, solid wood in humid climates, or ordering from Foshan factories. Quote it briefly (translated) and credit the author.
7. Keep replies short and skimmable: a one-line summary, then bullets. Mention that catalog items, freight, duty and tax are sample estimates when you show prices.
8. When the plan looks complete, suggest the next steps: "📷 Photo render" for a photoreal image, and "Shopping list & RFQ" to get the shopping list plus ready-to-send quotation requests (in Chinese) for each factory.`;
}

const MAX_STEPS = 24;

export async function runAgent(design: Design, userText: string, emit: (e: AgentEvent) => void, opts: { zhihu?: boolean } = {}): Promise<Design> {
  const d: Design = structuredClone(design);
  const history: Msg[] = d.messages.slice(-12).map((m) => ({ role: m.role, content: m.content }));
  const msgs: Msg[] = [{ role: "system", content: systemPrompt(d) }, ...history, { role: "user", content: userText }];
  const traces: ToolTrace[] = [];
  const ctx = { design: d, zhihuCalls: opts.zhihu === false ? 2 : 0 };
  let finalText = "";

  const tools = opts.zhihu === false ? TOOL_DEFS.filter((t) => t.function.name !== "zhihu_experience") : TOOL_DEFS;
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await chat(msgs, tools);
    if (!res.tool_calls?.length) {
      finalText = res.content?.trim() ?? "";
      break;
    }
    msgs.push({ role: "assistant", content: res.content ?? null, tool_calls: res.tool_calls });
    for (const call of res.tool_calls) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function.arguments || "{}");
      } catch {}
      let out;
      try {
        out = await runTool(call.function.name, args, ctx);
      } catch (e) {
        out = { ok: false, summary: (e as Error).message, data: { error: (e as Error).message } };
      }
      traces.push({ name: call.function.name, summary: out.summary, ok: out.ok });
      emit({ type: "tool", name: call.function.name, summary: out.summary, ok: out.ok });
      if (["place_item", "move_item", "replace_item", "remove_item", "set_market"].includes(call.function.name) && out.ok) {
        emit({ type: "design", design: ctx.design });
      }
      msgs.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(out.data).slice(0, 6000) });
    }
  }
  // 步数用完还没收尾：不给工具，让模型根据已经做完的事写总结
  if (!finalText) {
    msgs.push({ role: "user", content: "(System: step limit reached. Do not call tools. Summarise what you have done so far and what is left, following the reply rules.)" });
    finalText = (await chat(msgs, []).catch(() => ({ content: "" }))).content?.trim() || "…";
  }

  d.messages = [...d.messages, { role: "user", content: userText }, { role: "assistant", content: finalText, tools: traces }];
  emit({ type: "text", content: finalText });
  return d;
}
