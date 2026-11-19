import { FLOORS, WALLPAPERS, validateFinishes } from "../home/finishes";
// 智能体可调用的工具。所有对设计的修改都经过摆放引擎校验；价格、关税、合规全部由程序计算。
import { CATALOG, CATEGORIES, STYLES, findItem, searchCatalog } from "../home/catalog";
import { designFloorplan } from "../home/floorplan";
import { autoPlace, validate } from "../home/layout";
import { report } from "../home/budget";
import { makeVariant } from "../home/variants";
import { MARKETS, findMarket } from "../home/markets";
import { findExperience } from "../evidence";
import type { Design, Placement } from "../home/types";
import type { ToolDef } from "./llm";

export const TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "set_finishes",
      description: "Apply the interior style to the 3D scene and panorama. Choose the wall colour, wallpaper pattern, and flooring that fit the user's direction.",
      parameters: {
        type: "object",
        properties: {
          wallColor: { type: "string", description: "Six-digit hex colour, for example #e7dfd1" },
          wallpaper: { type: "string", enum: WALLPAPERS },
          floor: { type: "string", enum: FLOORS },
        },
        required: ["wallColor", "wallpaper", "floor"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_floorplan",
      description: "Read the home's floor plan (rooms with id, type, area and size in metres) and the furniture currently placed.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "search_catalog",
      description: `Search the Greater Bay Area factory catalog (sample data). Pass several categories at once to save steps (e.g. everything for a living room in one call). Categories: ${CATEGORIES.join(", ")}. Styles: ${STYLES.join(", ")}.`,
      parameters: {
        type: "object",
        properties: {
          categories: { type: "array", items: { type: "string", enum: CATEGORIES }, description: "one or more categories" },
          category: { type: "string", enum: CATEGORIES },
          style: { type: "string", enum: STYLES },
          max_width_m: { type: "number" },
          max_price_cny: { type: "number" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "place_item",
      description:
        "Place a catalog item in a room. The layout engine always computes the exact position: it finds a valid spot automatically (wall-aligned items go against a wall facing into the room). Use near_uid to put an item in front of another (coffee table/rug in front of the sofa, chairs at the dining table, lamp next to the sofa). Fails with a reason if it does not fit.",
      parameters: {
        type: "object",
        properties: {
          item_id: { type: "string" },
          room_id: { type: "string" },
          near_uid: { type: "string", description: "uid of an already placed item to place this one in front of / next to" },
          facing_uid: { type: "string", description: "uid of an already placed item this one should face across the room (TV cabinet facing the sofa, sofa facing the TV cabinet). The engine picks the opposite wall." },
        },
        required: ["item_id", "room_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "move_item",
      description: "Move a placed item to another spot chosen by the layout engine: another room (room_id), next to / in front of another item (near_uid), or facing another item across the room (facing_uid).",
      parameters: {
        type: "object",
        properties: { uid: { type: "string" }, room_id: { type: "string" }, near_uid: { type: "string" }, facing_uid: { type: "string" } },
        required: ["uid"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "replace_item",
      description: "Swap a placed item for another catalog item (keeps the spot if it still fits, otherwise re-places it in the same room).",
      parameters: { type: "object", properties: { uid: { type: "string" }, item_id: { type: "string" } }, required: ["uid", "item_id"] },
    },
  },
  {
    type: "function",
    function: { name: "remove_item", description: "Remove a placed item.", parameters: { type: "object", properties: { uid: { type: "string" } }, required: ["uid"] } },
  },
  {
    type: "function",
    function: {
      name: "set_market",
      description: `Set the destination country the furniture will be shipped to. One of: ${MARKETS.map((m) => m.code).join(", ")}.`,
      parameters: { type: "object", properties: { code: { type: "string", enum: MARKETS.map((m) => m.code) } }, required: ["code"] },
    },
  },
  {
    type: "function",
    function: {
      name: "get_budget",
      description: "Compute the landed cost for the current design in the destination market (goods, LCL sea freight, import duty, sales tax, local currency, lead time) and check electrical compliance (voltage, plug, local certification).",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "compare_plans",
      description: "Compare the current design with a money-saving version and a premium version (same layout, swapped to cheaper / higher-end items of the same category). Use when the user is over budget or asks for options.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "zhihu_experience",
      description:
        "Look up real first-hand experience on Zhihu (Chinese Q&A community) about a topic, e.g. shipping furniture overseas, buying from Foshan factories, solid wood cracking in humid climates. Returns one verbatim quote with author and link. Query must be in Simplified Chinese. Use at most twice per reply.",
      parameters: { type: "object", properties: { query_zh: { type: "string" }, topic: { type: "string" } }, required: ["query_zh", "topic"] },
    },
  },
];

let seq = 0;
const newUid = (d: Design) => {
  const used = new Set(d.placements.map((p) => p.uid));
  let u: string;
  do u = `p${(++seq).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  while (used.has(u));
  return u;
};

const brief = (p: Placement) => {
  const it = findItem(p.itemId)!;
  return { uid: p.uid, item_id: p.itemId, name: it.name.en, room_id: p.roomId, x: p.x, z: p.z, rot: p.rot, size_m: `${it.w}×${it.d}×${it.h}` };
};

type Ctx = { design: Design; zhihuCalls: number };
type Result = { ok: boolean; summary: string; data: unknown };

export async function runTool(name: string, args: Record<string, unknown>, ctx: Ctx): Promise<Result> {
  const fp = designFloorplan(ctx.design);
  const d = ctx.design;
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);
  const num = (k: string) => (typeof args[k] === "number" ? (args[k] as number) : undefined);

  switch (name) {
    case "set_finishes": {
      d.finishes = validateFinishes(args);
      return { ok: true, summary: `${d.finishes.wallpaper} · ${d.finishes.floor}`, data: d.finishes };
    }
    case "get_floorplan": {
      const rooms = fp.rooms.map((r) => {
        const xs = r.polygon.map((p) => p.x);
        const zs = r.polygon.map((p) => p.z);
        return { room_id: r.id, type: r.kind, name: r.name.en, area_m2: r.area, size_m: `${(Math.max(...xs) - Math.min(...xs)).toFixed(1)}×${(Math.max(...zs) - Math.min(...zs)).toFixed(1)}` };
      });
      return { ok: true, summary: `${rooms.length} rooms`, data: { rooms, doors: fp.doors.length, finishes: d.finishes, placed: d.placements.map(brief), market: d.market } };
    }
    case "search_catalog": {
      const cats = Array.isArray(args.categories) ? (args.categories as unknown[]).filter((c): c is string => typeof c === "string") : [];
      if (str("category")) cats.push(str("category")!);
      const q = { style: str("style"), maxWidth: num("max_width_m"), maxPriceCny: num("max_price_cny") };
      const items = cats.length ? [...new Set(cats)].flatMap((category) => searchCatalog({ ...q, category })) : searchCatalog(q);
      return {
        ok: true,
        summary: `${items.length} items`,
        data: items.map((x) => ({ item_id: x.id, category: x.category, name: x.name.en, styles: x.styles, size_m: `${x.w}×${x.d}×${x.h}`, price_cny: x.priceCny, origin: x.city, lead_days: x.leadDays, electric: x.electric ? x.electric.voltages.join("/") : undefined })),
      };
    }
    case "place_item":
    case "move_item": {
      const isMove = name === "move_item";
      const existing = isMove ? d.placements.find((p) => p.uid === str("uid")) : undefined;
      if (isMove && !existing) return { ok: false, summary: "no such item", data: { error: "unknown uid" } };
      const itemId = existing?.itemId ?? str("item_id")!;
      const roomId = str("room_id") ?? existing?.roomId ?? "";
      if (!findItem(itemId)) {
        // 模型编了个 id：给出同前缀的真实 id，下一步就能改对
        const pre = (itemId ?? "").split("-")[0];
        const similar = CATALOG.filter((x) => x.id.startsWith(pre)).map((x) => x.id).slice(0, 8);
        return { ok: false, summary: `unknown item ${itemId}`, data: { error: "unknown item_id — use an item_id exactly as returned by search_catalog", similar_ids: similar } };
      }
      const uid = existing?.uid ?? newUid(d);
      const others = d.placements.filter((p) => p.uid !== uid);
      let p: Placement | null;
      {
        p = autoPlace(fp, others, uid, itemId, roomId, str("near_uid"), str("facing_uid"));
        // 挨着某件家具放不下时，退一步在同一个房间里另找位置（床头柜除外：只能在床头两侧）
        let note: string | undefined;
        if (!p && (str("near_uid") || str("facing_uid")) && findItem(itemId)!.shape !== "nightstand") {
          p = autoPlace(fp, others, uid, itemId, roomId);
          if (p) note = "Could not fit next to / facing the requested item, so the engine placed it elsewhere in the same room.";
        }
        if (p && note) {
          d.placements = [...others, p];
          return { ok: true, summary: `${findItem(itemId)!.name.en}`, data: { ...brief(p), note } };
        }
        if (!p) return { ok: false, summary: "no space", data: { error: "No valid position in this room (too big, or blocked by other furniture/doors). Try a smaller item or remove something." } };
      }
      d.placements = [...others, p];
      return { ok: true, summary: `${findItem(itemId)!.name.en}`, data: brief(p) };
    }
    case "replace_item": {
      const old = d.placements.find((p) => p.uid === str("uid"));
      const it = findItem(str("item_id") ?? "");
      if (!old || !it) return { ok: false, summary: "bad uid or item", data: { error: "unknown uid or item_id" } };
      const others = d.placements.filter((p) => p.uid !== old.uid);
      let p: Placement | null = { ...old, itemId: it.id };
      if (!validate(fp, others, p).ok) p = autoPlace(fp, others, old.uid, it.id, old.roomId);
      if (!p) return { ok: false, summary: "doesn't fit", data: { error: "The new item does not fit in that room." } };
      d.placements = [...others, p];
      return { ok: true, summary: it.name.en, data: brief(p) };
    }
    case "remove_item": {
      const before = d.placements.length;
      d.placements = d.placements.filter((p) => p.uid !== str("uid"));
      return { ok: before !== d.placements.length, summary: "removed", data: { remaining: d.placements.length } };
    }
    case "set_market": {
      const m = findMarket(str("code") ?? "");
      if (!m) return { ok: false, summary: "unknown market", data: { error: "unknown market" } };
      d.market = m.code;
      return { ok: true, summary: m.name.en, data: m };
    }
    case "get_budget": {
      const { budget: b, compliance: c } = report(d);
      return {
        ok: true,
        summary: `${b.currency} ${b.totalLocal.toLocaleString("en")}`,
        data: {
          ...b,
          lines: undefined,
          items: b.lines.length,
          compliance: c.map((x) => ({ level: x.level, kind: x.kind, message: x.message.en })),
          note: "Rates, freight, duty and tax are sample estimates. freightMode LCL = shared container, FCL20 = own 20ft container.",
        },
      };
    }
    case "compare_plans": {
      const out = (["save", "premium"] as const).map((m) => {
        const v = makeVariant(d, m);
        return { mode: m, total_local: v.totalLocal, currency: v.currency, swaps: v.swaps.map((s) => `${findItem(s.from)?.name.en} → ${findItem(s.to)?.name.en}`) };
      });
      const cur = report(d).budget.totalLocal;
      return { ok: true, summary: out.map((o) => `${o.mode} ${o.currency} ${o.total_local.toLocaleString("en")}`).join(" / "), data: { current_total_local: cur, variants: out, note: "The user can apply a variant from the side panel." } };
    }
    case "zhihu_experience": {
      if (ctx.zhihuCalls >= 2) return { ok: true, summary: "limit", data: { found: false, note: "Zhihu lookup limit reached for this reply — skip it." } };
      ctx.zhihuCalls++;
      const q = str("query_zh") ?? "";
      const ev = await findExperience(q, str("topic") ?? q);
      // 搜不到不是工具出错：正常返回「没有结果」，让模型换个说法或跳过
      if (!ev) return { ok: true, summary: "no result", data: { found: false, note: "No verified quote found for this wording. Try different Simplified Chinese keywords once, or skip." } };
      const note = { query: q, quote: ev.quote, author: ev.source.author, url: ev.source.url, verified: ev.verified };
      d.notes = [...d.notes.filter((n) => n.quote !== note.quote), note];
      return { ok: true, summary: `@${ev.source.author}`, data: { quote_zh: ev.quote, author: ev.source.author, url: ev.source.url, verified_verbatim: true } };
    }
  }
  return { ok: false, summary: "unknown tool", data: { error: `unknown tool ${name}` } };
}

export { CATALOG };
