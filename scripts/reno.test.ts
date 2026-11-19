// 本地装修报价核对：npx tsx --test scripts/reno.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { autoPlace } from "../src/lib/home/layout";
import { PRESETS } from "../src/lib/home/presets";
import { cabinetCapacityFt, classify, lengthFt, normaliseLines, parseRenoText, plannedCounts, reviewRenoQuote, SAMPLE_CARPENTRY_QUOTE, SAMPLE_RENO_QUOTE } from "../src/lib/home/renoQuote";
import { runTool } from "../src/lib/agent/tools";
import type { Design, Placement } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";
process.env.LLM_API_KEY = ""; // 只测规则解析

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
function furnish(): Placement[] {
  const out: Placement[] = [];
  const put = (uid: string, itemId: string, roomId: string, near?: string, facing?: string) => {
    const p = autoPlace(hdb, out, uid, itemId, roomId, near, facing);
    assert.ok(p);
    out.push(p);
  };
  put("sofa", "SOF-JP-3", "living");
  put("tv", "CAB-TV-OAK", "living", undefined, "sofa");
  put("bed", "BED-Q-OAK", "master");
  put("ns", "NS-OAK", "master", "bed");
  put("desk", "DSK-LIFT", "bed2");
  return out;
}
const plan = electricalPlan({ fp: hdb, placements: furnish(), utilityPoints: [{ kind: "panel", x: hdb.doors[0].x + 0.8, z: hdb.doors[0].z + 0.3 }], settings: { smartLevel: "ready", waterHeater: "storage", kitchen: [], laundry: [], install: "concealed" }, market: "SG", lookup: findItem });

test("分类：专线、配电箱、凿墙优先于插座", () => {
  assert.equal(classify("Aircon isolator 20A power point 3 nos"), "dedicated");
  assert.equal(classify("13A twin switched socket outlet"), "power_point");
  assert.equal(classify("DB box replacement with RCCB"), "db");
  assert.equal(classify("Hacking of wall for new socket"), "other");
  assert.equal(classify("Data point Cat6"), "data_point");
  assert.equal(classify("2-gang switch"), "switch");
  assert.equal(classify("灯位 8 个"), "lighting_point");
});

test("规则解析示例报价：数量、单价、金额、合计", () => {
  const p = parseRenoText(SAMPLE_RENO_QUOTE);
  assert.equal(p.statedTotal, 7100);
  assert.equal(p.lines.length, 9);
  const first = p.lines[0];
  assert.deepEqual([first.cat, first.qty, first.unit, first.amount], ["power_point", 32, 85, 2720]);
  const db = p.lines.find((l) => l.cat === "db")!;
  assert.deepEqual([db.qty, db.amount], [1, 780]);
});

test("核对：多报的插座、合计不符、防空房凿墙、未提 LEW 的提示", () => {
  const q = { ...parseRenoText(SAMPLE_RENO_QUOTE), text: SAMPLE_RENO_QUOTE };
  const r = reviewRenoQuote(q, plan, "SG", "SGD");
  const codes = r.issues.map((i) => `${i.code}:${i.cat ?? ""}`);
  const planned = plannedCounts(plan);
  assert.ok((planned.power_point ?? 0) < 32 - 2, "示例报价的插座明显多于布局需要");
  assert.ok(codes.includes("over:power_point"));
  assert.ok(codes.includes("total:"));
  assert.ok(codes.includes("shelter:"));
  assert.ok(!codes.includes("lew:"), "示例写了 by LEW");
  assert.equal(r.sum, 6800);
  assert.equal(r.issues[0].level, "risk"); // 风险排在前面
  const row = r.rows.find((x) => x.cat === "power_point")!;
  assert.equal(row.planned, planned.power_point);
});

test("逐行算术错误；单价偏高；没有家具时提示先摆家具", () => {
  const text = "Lighting point 10 nos @ $120 = $1,200\nSocket 4 nos @ $80 = $350";
  const q = { ...parseRenoText(text), text };
  const r = reviewRenoQuote(q, null, "SG", "SGD");
  const codes = r.issues.map((i) => i.code);
  assert.ok(codes.includes("line_math"));
  assert.ok(codes.includes("unit_high")); // 灯位 120 > 80 × 1.15
  assert.ok(codes.includes("no_plan"));
  assert.ok(codes.includes("lew"));
  assert.equal(r.rows.find((x) => x.cat === "lighting_point")!.planned, undefined);
});

test("大模型结果校验：非法类别按文字重新归类，非法数字丢弃", () => {
  const lines = normaliseLines([{ text: "Data point x 4", category: "bogus", qty: 4, unit_price: "120", amount: -5 }, { text: "" }, "x"]);
  assert.deepEqual(lines, [{ text: "Data point x 4", cat: "data_point", qty: 4, unit: 120, amount: undefined }]);
});

test("智能体工具：解析、存进方案、返回按类别的比较", async () => {
  const d: Design = { id: "renotest01", createdAt: 0, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", placements: furnish(), messages: [], notes: [], utilityPoints: [{ kind: "panel", x: hdb.doors[0].x + 0.8, z: hdb.doors[0].z + 0.3 }] };
  const ctx = { design: d, zhihuCalls: 0 };
  const out = await runTool("review_reno_quote", { text: SAMPLE_RENO_QUOTE }, ctx);
  assert.equal(out.ok, true);
  assert.equal(ctx.design.renoQuotes?.length, 1);
  const data = out.data as { by_category: { category: string; quoted: number; layout_needs?: number }[]; issues: { level: string }[] };
  assert.ok(data.by_category.some((c) => c.category.startsWith("Power points") && c.quoted === 32 && (c.layout_needs ?? 0) > 0));
  assert.ok(data.issues.some((i) => i.level === "risk"));
});

test("定制柜分类和长度：英尺、米换算；柜体行里提到灯不算柜体", () => {
  assert.equal(classify("Full height wardrobe 12 ft"), "wardrobe");
  assert.equal(classify("Kitchen bottom cabinet 16 ft"), "kitchen_base");
  assert.equal(classify("Top kitchen cabinet 10ft"), "kitchen_wall");
  assert.equal(classify("Shoe cabinet 5 ft"), "shoe_cabinet");
  assert.equal(classify("TV console with feature wall"), "tv_console");
  assert.equal(classify("Wardrobe LED light point 2 nos"), "lighting_point");
  assert.equal(lengthFt("18 ft @ $230"), 18);
  assert.equal(lengthFt("衣柜 3.5 米"), 11.5);
  assert.equal(lengthFt("13A socket 2 nos"), undefined);
});

test("户型可用墙长：衣柜取每间卧室最长的可用墙，厨房扣门洞", () => {
  const cap = cabinetCapacityFt(hdb);
  assert.equal(cap.bedrooms, 3);
  assert.ok(cap.wardrobe >= 35 && cap.wardrobe <= 45, `wardrobe ${cap.wardrobe}`);
  assert.ok(cap.kitchen > 20 && cap.kitchen < 42, `kitchen ${cap.kitchen}`);
});

test("定制柜核对：衣柜超过墙长、吊柜比下柜长、每英尺单价偏高；不提电工的 LEW", () => {
  const q = { ...parseRenoText(SAMPLE_CARPENTRY_QUOTE), text: SAMPLE_CARPENTRY_QUOTE };
  assert.deepEqual(q.lines.map((l) => [l.cat, l.qty, l.qtyUnit]), [["wardrobe", 48, "ft"], ["kitchen_base", 16, "ft"], ["kitchen_wall", 18, "ft"], ["shoe_cabinet", 5, "ft"], ["tv_console", 8, "ft"]]);
  const r = reviewRenoQuote(q, null, "SG", "SGD", hdb);
  const codes = r.issues.map((i) => `${i.code}:${i.cat ?? ""}`);
  assert.ok(codes.includes("over_wall:wardrobe"));
  assert.ok(codes.includes("wall_over_base:kitchen_wall"));
  assert.ok(codes.includes("unit_high:tv_console"));
  assert.ok(!codes.some((c) => c.startsWith("lew") || c.startsWith("no_plan")), "只有定制柜时不提电工");
  const wd = r.rows.find((x) => x.cat === "wardrobe")!;
  assert.equal(wd.unit, "ft");
  assert.equal(wd.capacity, true);
  assert.equal(wd.planned, cabinetCapacityFt(hdb).wardrobe);
});

test("大模型结果：按米报的柜体换成英尺，单价换成每英尺", () => {
  const [l] = normaliseLines([{ text: "Wardrobe 3 m", category: "wardrobe", qty: 3, qty_unit: "m", unit_price: 656.16, amount: 1968.48 }]);
  assert.equal(l.qty, 9.8);
  assert.equal(l.unit, 200);
  assert.equal(l.qtyUnit, "ft");
});
