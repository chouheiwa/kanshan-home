import assert from "node:assert/strict";
import test from "node:test";
import { parseDxf } from "../src/lib/home/cad";
import { validateImportedPlan } from "../src/lib/home/importPlan";
import { utilityRoutes } from "../src/lib/home/utilities";

const dxf = (pairs: (string | number)[][]) => pairs.flat().join("\n");
const room = (kind: string, x: number) => [[0, "LWPOLYLINE"], [8, kind], [90, 4], [70, 1], [10, x], [20, 0], [10, x + 4000], [20, 0], [10, x + 4000], [20, -4000], [10, x], [20, -4000]];
const drawing = dxf([[0, "SECTION"], [2, "HEADER"], [9, "$INSUNITS"], [70, 4], [0, "ENDSEC"], [0, "SECTION"], [2, "ENTITIES"], ...room("ROOM_LIVING", 0), ...room("ROOM_KITCHEN", 4000), [0, "LINE"], [8, "S-WALL"], [10, 0], [20, 0], [11, 4000], [21, 0], [0, "ENDSEC"], [0, "EOF"]]);

test("CAD units, room types and structural clues survive import", () => {
  const plan = parseDxf(drawing);
  assert.equal(plan.rooms[0].area, 16);
  assert.equal(plan.rooms[1].kind, "kitchen");
  assert.equal(plan.wallClues[0].reason, "label");
  assert.throws(() => parseDxf(drawing.replace("$INSUNITS", "$OTHER")), /width/i);
});

test("invalid geometry and untrusted fields are rejected or sanitized", () => {
  const plan = parseDxf(drawing);
  assert.throws(() => validateImportedPlan({ ...plan, rooms: [{ ...plan.rooms[0], polygon: [{ x: 0, z: 0 }, { x: 3, z: 3 }, { x: 0, z: 3 }, { x: 3, z: 0 }] }] }));
  assert.equal(validateImportedPlan({ ...plan, bounds: { minX: -999 } }).bounds.minX, 0);
});

test("cross-room utility paths require a marked door", () => {
  const plan = parseDxf(drawing);
  const points = [{ kind: "panel" as const, x: 1, z: 2 }, { kind: "power" as const, x: 7, z: 2 }];
  assert.equal(utilityRoutes(plan, points)[0].path, null);
  plan.doors.push({ id: "door", x: 4, z: 2, rad: 0 });
  const path = utilityRoutes(plan, points)[0].path;
  assert.ok(path?.some((p) => p.x === 4 && p.z === 2));
});

test("a PNG drawing becomes scaled rooms and thick-wall clues without a vision model", async () => {
  const { default: sharp } = await import("sharp");
  const { readUploadedPlan } = await import("../src/lib/home/readPlan");
  const png = await sharp(Buffer.from('<svg width="410" height="220" xmlns="http://www.w3.org/2000/svg"><rect width="410" height="220" fill="white"/><path d="M12 12 H398 V208 H12 Z M205 12 V208" stroke="black" stroke-width="12" fill="none"/></svg>')).png().toBuffer();
  const plan = await readUploadedPlan(png, "png", 8);
  assert.equal(plan.rooms.length, 2);
  assert.ok(plan.rooms.every((r) => r.area > 12 && r.area < 16));
  assert.ok(plan.wallClues.some((w) => w.reason === "solid_fill" || w.reason === "thick"));
  await assert.rejects(readUploadedPlan(png, "png"), /width/i);
});

test("the agent saves validated finishes and the AI render prompt uses the imported room", async () => {
  const { runTool } = await import("../src/lib/agent/tools");
  const { buildArchitecturalPrompt } = await import("../src/lib/home/aiRender");
  const plan = parseDxf(drawing);
  const design: import("../src/lib/home/types").Design = {
    id: "fixture", createdAt: 0, market: "SG", lang: "en", importedFloorplan: plan, placements: [], messages: [], notes: [],
  };
  const ctx = { design, zhihuCalls: 0 };
  await runTool("set_finishes", { wallColor: "#EFE3D1", wallpaper: "stripe", floor: "walnut" }, ctx);
  assert.deepEqual(design.finishes, { wallColor: "#efe3d1", wallpaper: "stripe", floor: "walnut" });
  const bundle = buildArchitecturalPrompt(design, plan, { roomId: plan.rooms[1].id, style: "cream_wood" });
  assert.equal(bundle.roomId, plan.rooms[1].id);
  assert.equal(plan.rooms[1].kind, "kitchen");
  assert.match(bundle.prompt, /#efe3d1/);
  assert.match(bundle.prompt, /walnut flooring/);
  await assert.rejects(runTool("set_finishes", { wallColor: "invalid", wallpaper: "plain", floor: "oak" }, ctx));
});

test("a visible opening in a PNG partition is recognized as a door candidate", async () => {
  const { default: sharp } = await import("sharp");
  const { readUploadedPlan } = await import("../src/lib/home/readPlan");
  const png = await sharp(Buffer.from('<svg width="410" height="220" xmlns="http://www.w3.org/2000/svg"><rect width="410" height="220" fill="white"/><path d="M12 12 H398 V208 H12 Z M205 12 V85 M205 124 V208" stroke="black" stroke-width="12" fill="none"/></svg>')).png().toBuffer();
  const plan = await readUploadedPlan(png, "png", 8);
  assert.equal(plan.rooms.length, 2);
  assert.ok(plan.doors.some((p) => Math.abs(p.x - 4) < 0.2 && p.z > 1.7 && p.z < 2.3));
});

test("a structural clue blocks a crossing even inside one room", () => {
  const plan = parseDxf(drawing);
  plan.wallClues.push({ a: { x: 2, z: 0 }, b: { x: 2, z: 4 }, reason: "label" });
  const [route] = utilityRoutes(plan, [{ kind: "panel", x: 1, z: 2 }, { kind: "power", x: 3, z: 2 }]);
  assert.equal(route.path, null);
});

test("a style request updates finishes and places furniture against the imported room", async () => {
  const { createServer } = await import("node:http");
  const { runAgent } = await import("../src/lib/agent/agent");
  const plan = parseDxf(drawing);
  const userText = "Use a cream linen wallpaper, walnut flooring, and add a sofa to my living room.";
  const requests: Array<{ messages: { role: string; content: string }[] }> = [];
  const replies = [
    { name: "get_floorplan", args: {} },
    { name: "set_finishes", args: { wallColor: "#eadfce", wallpaper: "linen", floor: "walnut" } },
    { name: "place_item", args: { item_id: "SOF-JP-3", room_id: plan.rooms[0].id } },
    { name: "get_budget", args: {} },
  ];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push(JSON.parse(Buffer.concat(chunks).toString()));
    const reply = replies[requests.length - 1];
    const message = reply ? { content: null, tool_calls: [{
      id: String(requests.length), type: "function", function: { name: reply.name, arguments: JSON.stringify(reply.args) },
    }] } : { content: "Finished." };
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address() as { port: number };
  const before = { base: process.env.LLM_BASE_URL, key: process.env.LLM_API_KEY };
  process.env.LLM_BASE_URL = `http://127.0.0.1:${address.port}/v1`;
  process.env.LLM_API_KEY = "local-test";
  try {
    const design = await runAgent({
      id: "fixture", createdAt: 0, market: "SG", lang: "en", importedFloorplan: plan, placements: [], notes: [],
      messages: [
        { role: "user", content: "Keep the budget below SGD 4,000." },
        ...Array.from({ length: 22 }, (_, i) => ({ role: i % 2 ? "user" as const : "assistant" as const, content: `Earlier turn ${i}` })),
      ],
    }, userText, () => {}, { zhihu: false });
    assert.equal(design.finishes?.wallpaper, "linen");
    assert.equal(design.finishes?.floor, "walnut");
    assert.equal(design.placements[0]?.roomId, "room-1");
    assert.ok(requests[0].messages.some((m) => m.role === "user" && m.content === userText));
    assert.ok(requests[0].messages.some((m) => m.role === "user" && m.content.includes("SGD 4,000")));
  } finally {
    server.close();
    if (before.base === undefined) delete process.env.LLM_BASE_URL;
    else process.env.LLM_BASE_URL = before.base;
    if (before.key === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = before.key;
  }
});

test("a conversation can start without a plan, then attach one without losing the brief", async () => {
  const { applyConversationPlan } = await import("../src/lib/home/conversation");
  const { runTool } = await import("../src/lib/agent/tools");
  const plan = parseDxf(drawing);
  const design: import("../src/lib/home/types").Design = {
    id: "session", createdAt: 0, market: "SG", lang: "en", awaitingFloorplan: true, placements: [],
    messages: [{ role: "user", content: "Walnut floors and a reading corner." }], notes: [],
  };
  const context = { design, zhihuCalls: 0 };
  const noPlan = await runTool("get_floorplan", {}, context);
  assert.equal((noPlan.data as { status: string }).status, "awaiting_floorplan");
  assert.equal((await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, context)).ok, false);
  applyConversationPlan(design, plan);
  assert.equal(design.messages[0].content, "Walnut floors and a reading corner.");
  assert.equal(design.messages.at(-1)?.artifacts?.[0].kind, "walls");
  assert.equal(design.awaitingFloorplan, undefined);
  const panorama = await runTool("show_result", { kind: "panorama", room_id: "room-2" }, context);
  assert.deepEqual(panorama.artifact, { kind: "panorama", roomId: "room-2", revision: 1 });
  assert.equal((await runTool("show_result", { kind: "panorama", room_id: "invented" }, context)).ok, false);
});
