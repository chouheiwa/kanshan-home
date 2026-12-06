// Item #163 regression tests: Upgraded Dual-Engine Floorplan Recognition
// Covers 4 tough real-world scenarios:
//   1. Beike/developer colored JPG with furniture, colored floors, diagonal watermarks & doorway openings
//   2. CAD-exported double-line hollow walls + dimension lines + room text PNG
//   3. Low-contrast phone-captured uneven gray paper JPG with blur & compression
//   4. VLM drifted-coordinate JSON -> Geometric Orthogonal Snap Stitcher + Mock VLM HTTP & graceful fallback

import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import sharp from "sharp";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";
process.env.FLOORPLAN_VISION_BASE_URL = "";
process.env.FLOORPLAN_VISION_MODEL = "";

import { distanceToEdge } from "../src/lib/home/importPlan";
import { readUploadedPlan } from "../src/lib/home/readPlan";
import { stitchVisionFloorplan } from "../src/lib/home/visionPlan";

const BEIKE_COLORED_SVG = Buffer.from(`
<svg width="900" height="680" xmlns="http://www.w3.org/2000/svg">
  <rect width="900" height="680" fill="#ffffff"/>
  <text x="450" y="34" font-size="20" fill="#555" text-anchor="middle">幸福花园 A户型 · 3室2厅1卫 · 建面约102㎡</text>
  <circle cx="835" cy="60" r="18" fill="none" stroke="#888" stroke-width="2"/>
  <text x="835" y="66" font-size="14" fill="#666" text-anchor="middle">N</text>

  <!-- Colored room floors (oak wood, blue-gray wet tiles, green balcony) -->
  <rect x="80" y="90" width="460" height="300" fill="#f3e3c9"/>
  <rect x="540" y="90" width="270" height="170" fill="#dce7f0"/>
  <rect x="540" y="260" width="270" height="130" fill="#d5e5f2"/>
  <rect x="80" y="390" width="330" height="220" fill="#ebd6b5"/>
  <rect x="410" y="390" width="260" height="220" fill="#f0dfc2"/>
  <rect x="670" y="390" width="140" height="220" fill="#d8ecd8"/>

  <!-- Furniture shapes (sofa, coffee table, dining set, 2 beds with pillows, kitchen counter, toilet) -->
  <rect x="115" y="135" width="170" height="58" rx="6" fill="#c79e72" stroke="#8d6b48" stroke-width="2"/>
  <rect x="145" y="215" width="110" height="45" rx="4" fill="#b3885d" stroke="#7c5c3e" stroke-width="1.5"/>
  <rect x="355" y="135" width="110" height="70" fill="#c9a57c" stroke="#7d5f42" stroke-width="2"/>
  <circle cx="385" cy="122" r="10" fill="#d8b994" stroke="#8d6b48" stroke-width="1.5"/>
  <circle cx="435" cy="122" r="10" fill="#d8b994" stroke="#8d6b48" stroke-width="1.5"/>
  <rect x="125" y="455" width="160" height="130" fill="#d9c0a3" stroke="#8b6f52" stroke-width="2"/>
  <rect x="140" y="545" width="55" height="28" fill="#ffffff" stroke="#8b6f52" stroke-width="1.5"/>
  <rect x="215" y="545" width="55" height="28" fill="#ffffff" stroke="#8b6f52" stroke-width="1.5"/>
  <rect x="465" y="465" width="135" height="115" fill="#d9c0a3" stroke="#8b6f52" stroke-width="2"/>
  <rect x="555" y="102" width="240" height="45" fill="#bccbd8" stroke="#6c7d8c" stroke-width="1.5"/>
  <ellipse cx="745" cy="325" rx="22" ry="15" fill="#ffffff" stroke="#6c7d8c" stroke-width="1.5"/>

  <!-- Diagonal gray watermarks -->
  <g opacity="0.22" transform="rotate(-24 450 340)">
    <text x="120" y="260" font-size="38" font-weight="bold" fill="#888">贝壳找房 · 链家</text>
    <text x="260" y="420" font-size="38" font-weight="bold" fill="#888">贝壳找房 · 链家</text>
    <text x="480" y="220" font-size="38" font-weight="bold" fill="#888">贝壳找房 · 链家</text>
  </g>

  <!-- Room text labels -->
  <text x="300" y="295" font-size="18" fill="#333" text-anchor="middle">客餐厅 31.5㎡</text>
  <text x="675" y="195" font-size="16" fill="#333" text-anchor="middle">厨房</text>
  <text x="675" y="335" font-size="16" fill="#333" text-anchor="middle">卫生间</text>
  <text x="245" y="438" font-size="17" fill="#333" text-anchor="middle">主卧</text>
  <text x="540" y="438" font-size="17" fill="#333" text-anchor="middle">次卧</text>
  <text x="740" y="505" font-size="16" fill="#333" text-anchor="middle">南阳台</text>

  <!-- Thick dark charcoal walls WITH real doorway openings (entry, kitchen, bath, 2 bedrooms, wide balcony) -->
  <g stroke="#2a2d32" stroke-width="14" stroke-linecap="square" fill="none">
    <path d="M80 90 H440 M510 90 H810 V610 H80 V90"/>
    <path d="M540 90 V155 M540 225 V295 M540 355 V390"/>
    <path d="M540 260 H810"/>
    <path d="M80 390 H315 M385 390 H445 M515 390 H695 M785 390 H810"/>
    <path d="M410 390 V610 M670 390 V610"/>
  </g>
  <!-- Quarter-circle door swing arcs -->
  <g stroke="#666" stroke-width="1.5" fill="none">
    <path d="M315 390 A70 70 0 0 1 385 460"/>
    <path d="M445 390 A70 70 0 0 0 515 460"/>
    <path d="M540 155 A70 70 0 0 1 610 225"/>
  </g>
</svg>
`);

const CAD_DOUBLE_LINE_SVG = Buffer.from(`
<svg width="860" height="620" xmlns="http://www.w3.org/2000/svg">
  <rect width="860" height="620" fill="#ffffff"/>
  <g stroke="#444" stroke-width="1.5" fill="none">
    <line x1="90" y1="45" x2="770" y2="45"/>
    <line x1="90" y1="35" x2="90" y2="75"/>
    <line x1="770" y1="35" x2="770" y2="75"/>
    <line x1="45" y1="85" x2="45" y2="545"/>
  </g>
  <text x="430" y="38" font-size="16" fill="#333" text-anchor="middle">11200</text>
  <text x="28" y="315" font-size="16" fill="#333" text-anchor="middle">7600</text>
  <g stroke="#111" stroke-width="2" fill="none">
    <rect x="90" y="85" width="680" height="460"/>
    <rect x="102" y="97" width="656" height="436"/>
    <line x1="430" y1="97" x2="430" y2="220"/><line x1="442" y1="97" x2="442" y2="220"/>
    <line x1="430" y1="295" x2="430" y2="533"/><line x1="442" y1="295" x2="442" y2="533"/>
    <line x1="102" y1="325" x2="240" y2="325"/><line x1="102" y1="337" x2="240" y2="337"/>
    <line x1="315" y1="325" x2="430" y2="325"/><line x1="315" y1="337" x2="430" y2="337"/>
    <line x1="442" y1="325" x2="550" y2="325"/><line x1="442" y1="337" x2="550" y2="337"/>
    <line x1="625" y1="325" x2="758" y2="325"/><line x1="625" y1="337" x2="758" y2="337"/>
  </g>
  <text x="265" y="210" font-size="18" fill="#222" text-anchor="middle">LIVING 24.5m2</text>
  <text x="600" y="210" font-size="18" fill="#222" text-anchor="middle">KITCHEN</text>
  <text x="265" y="445" font-size="18" fill="#222" text-anchor="middle">BEDROOM 1</text>
  <text x="600" y="445" font-size="18" fill="#222" text-anchor="middle">BEDROOM 2</text>
</svg>
`);

const PHONE_LOW_CONTRAST_SVG = Buffer.from(`
<svg width="820" height="600" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#c9c6bf"/>
      <stop offset="50%" stop-color="#dedbd4"/>
      <stop offset="100%" stop-color="#b5b2aa"/>
    </linearGradient>
  </defs>
  <rect width="820" height="600" fill="url(#paper)"/>
  <g stroke="#595c61" stroke-width="12" stroke-linecap="square" fill="none">
    <path d="M90 80 H730 V520 H90 Z"/>
    <path d="M430 80 V230 M430 295 V520"/>
    <path d="M90 315 H260 M330 315 H555 M620 315 H730"/>
  </g>
  <text x="260" y="200" font-size="18" fill="#777" text-anchor="middle">客厅</text>
  <text x="580" y="200" font-size="18" fill="#777" text-anchor="middle">厨房</text>
</svg>
`);

test("Scenario 1: Beike/developer colored JPG with furniture, watermarks & doorway gaps recognizes all 6 rooms without leaking", async () => {
  const jpg = await sharp(BEIKE_COLORED_SVG).jpeg({ quality: 82 }).toBuffer();
  const plan = await readUploadedPlan(jpg, "jpg", 11);

  assert.equal(plan.format, "jpg");
  assert.equal(plan.recognition?.engine, "cv_enhanced");
  assert.equal(plan.recognition?.confidence, "high");
  assert.ok(plan.recognition?.sourceCrop, "sourceCrop metadata should be populated for underlay alignment");
  assert.equal(plan.rooms.length, 6, `Expected 6 separate rooms, got ${plan.rooms.length}`);
  assert.ok(plan.doors.length >= 4, `Expected >= 4 detected doors across openings, got ${plan.doors.length}`);

  const totalArea = plan.rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(totalArea > 65 && totalArea < 88, `Expected realistic total area (~75m² for 11m wide), got ${totalArea}`);
  assert.ok(plan.rooms.some((r) => r.kind === "living"), "Largest room inferred as living");
  assert.ok(plan.rooms.some((r) => r.kind === "bedroom"), "Medium rooms inferred as bedroom");
  assert.ok(JSON.stringify(plan).length > 1800, "Rich multi-room JSON must never degenerate to ~613B empty shell");
});

test("Scenario 2: CAD double-line hollow walls + dimension lines + text PNG fills wall cores and extracts 4 clean rooms", async () => {
  const png = await sharp(CAD_DOUBLE_LINE_SVG).png().toBuffer();
  const plan = await readUploadedPlan(png, "png", 11.2);

  assert.equal(plan.format, "png");
  assert.equal(plan.recognition?.engine, "cv_enhanced");
  assert.equal(plan.rooms.length, 4, `Expected 4 rooms without wall-cavity fragments, got ${plan.rooms.length}`);
  assert.ok(plan.doors.length >= 2, `Expected interior doorway detection, got ${plan.doors.length}`);

  for (const r of plan.rooms) {
    assert.ok(r.area > 12 && r.area < 26, `Each room area should be 12..26m², got ${r.area}`);
  }
});

test("Scenario 3: Low-contrast phone photo with uneven gray paper background & blur JPG extracts all 4 rooms cleanly", async () => {
  const phoneJpg = await sharp(PHONE_LOW_CONTRAST_SVG).blur(0.8).jpeg({ quality: 72 }).toBuffer();
  const plan = await readUploadedPlan(phoneJpg, "jpg", 10);

  assert.equal(plan.format, "jpg");
  assert.equal(plan.recognition?.engine, "cv_enhanced");
  assert.equal(plan.rooms.length, 4, `Expected 4 rooms on low-contrast phone photo, got ${plan.rooms.length}`);
  assert.ok(plan.doors.length >= 2, `Expected >= 2 doors on low-contrast phone photo, got ${plan.doors.length}`);
  const totalArea = plan.rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(totalArea > 50 && totalArea < 72, `Expected total area ~60m², got ${totalArea}`);
});

test("Scenario 4: VLM drifted coordinates JSON -> Orthogonal Snap Stitcher eliminates gaps/overlaps, snaps doors & scales by printed area", () => {
  // Simulate typical VLM output:
  // - 1 bogus whole-apartment wrapper box (must be discarded)
  // - Adjacent rooms have 15..25 unit gaps and slight overlaps
  // - Bathroom overlaps corner of living room (should auto-carve clean L-shaped living room!)
  // - Printed total area = 100 m² (gross -> ~85 m² net usable)
  const driftedVlm = {
    totalAreaM2: 100,
    areaKind: "gross",
    rooms: [
      { kind: "other", label: "整套户型", bbox: [95, 100, 905, 895] as [number, number, number, number] },
      { kind: "living", label: "客餐厅", bbox: [100, 100, 588, 558] as [number, number, number, number] },
      { kind: "kitchen", label: "厨房", bbox: [606, 104, 896, 368] as [number, number, number, number] },
      // Deliberately overlaps living room bottom-right by ~35 units to test L-carving & zero-overlap guarantee
      { kind: "bathroom", label: "客卫", bbox: [560, 385, 902, 565] as [number, number, number, number] },
      { kind: "bedroom", label: "主卧", bbox: [104, 578, 444, 888] as [number, number, number, number] },
      { kind: "bedroom", label: "次卧", bbox: [462, 582, 738, 892] as [number, number, number, number] },
      { kind: "balcony", label: "南阳台", bbox: [754, 580, 900, 886] as [number, number, number, number] },
    ],
    doors: [
      { x: 350, z: 95, kind: "entry" },
      { x: 595, z: 240, kind: "interior" },
      { x: 380, z: 570, kind: "interior" },
      { x: 520, z: 572, kind: "interior" },
      { x: 745, z: 720, kind: "interior" },
    ],
  };

  const plan = stitchVisionFloorplan(driftedVlm, {
    aspect: 0.75,
    fallbackWidthMetres: 10,
    format: "jpg",
    model: "test-vlm",
  });

  assert.equal(plan.recognition?.engine, "vision_ai");
  assert.equal(plan.recognition?.confidence, "high");
  assert.equal(plan.recognition?.detectedAreaM2, 100);
  assert.equal(plan.rooms.length, 6, "Wrapper box discarded; 6 genuine rooms preserved");

  // Verify total area was automatically scaled to ~85 m² (0.85 * 100 m² gross printed area)
  const totalArea = plan.rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(Math.abs(totalArea - 85) < 3, `Expected area ~85m² from printed 100m² gross, got ${totalArea}`);

  // Verify gaps between adjacent rooms were eliminated (master bed right edge === bed2 left edge)
  const master = plan.rooms.find((r) => r.name["zh-Hans"] === "主卧");
  const bed2 = plan.rooms.find((r) => r.name["zh-Hans"] === "次卧");
  assert.ok(master && bed2, "Chinese room labels preserved");
  const masterMaxX = Math.max(...master.polygon.map((p) => p.x));
  const bed2MinX = Math.min(...bed2.polygon.map((p) => p.x));
  assert.ok(Math.abs(masterMaxX - bed2MinX) < 0.01, `Shared wall must align exactly: ${masterMaxX} vs ${bed2MinX}`);

  // Verify every door strictly snapped onto a room wall edge (< 0.05m)
  assert.ok(plan.doors.length >= 4, `Expected >= 4 snapped doors, got ${plan.doors.length}`);
  for (const d of plan.doors) {
    const minDist = Math.min(
      ...plan.rooms.flatMap((r) =>
        r.polygon.map((a, i) => distanceToEdge(d, a, r.polygon[(i + 1) % r.polygon.length])),
      ),
    );
    assert.ok(minDist < 0.05, `Door (${d.x},${d.z}) should sit strictly on wall, dist=${minDist}`);
  }
});

test("Dual-engine orchestration: mock VLM succeeds with vision_ai and HTTP 400 unsupported vision gracefully degrades to cv_enhanced", async () => {
  let mode: "ok" | "unsupported" = "ok";
  const server = createServer(async (req, res) => {
    for await (const _chunk of req) {
      // drain body
    }
    res.setHeader("Content-Type", "application/json");
    if (mode === "unsupported") {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: { message: "This model does not support image_url multimodal input." } }));
      return;
    }
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                totalAreaM2: 102,
                areaKind: "gross",
                rooms: [
                  { kind: "living", label: "客餐厅", bbox: [90, 130, 595, 570] },
                  { kind: "kitchen", label: "厨房", bbox: [605, 130, 900, 380] },
                  { kind: "bathroom", label: "卫生间", bbox: [605, 390, 900, 570] },
                  { kind: "bedroom", label: "主卧", bbox: [90, 580, 450, 895] },
                  { kind: "bedroom", label: "次卧", bbox: [460, 580, 740, 895] },
                  { kind: "balcony", label: "南阳台", bbox: [750, 580, 900, 895] },
                ],
                doors: [{ x: 600, z: 260 }, { x: 380, z: 575 }],
              }),
            },
          },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const jpg = await sharp(BEIKE_COLORED_SVG).jpeg({ quality: 82 }).toBuffer();

  const prevBase = process.env.FLOORPLAN_VISION_BASE_URL;
  const prevModel = process.env.FLOORPLAN_VISION_MODEL;
  const prevKey = process.env.FLOORPLAN_VISION_API_KEY;
  process.env.FLOORPLAN_VISION_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.FLOORPLAN_VISION_MODEL = "mock-vlm-ok";
  process.env.FLOORPLAN_VISION_API_KEY = "test-key";

  try {
    // 1. VLM succeeds -> vision_ai
    mode = "ok";
    const vPlan = await readUploadedPlan(jpg, "jpg", undefined, 90);
    assert.equal(vPlan.recognition?.engine, "vision_ai");
    assert.equal(vPlan.rooms.length, 6);
    assert.ok(vPlan.rooms.some((r) => r.name["zh-Hans"] === "客餐厅"));

    // 2. VLM rejects image_url -> seamless degradation to cv_enhanced (no crash!)
    mode = "unsupported";
    process.env.FLOORPLAN_VISION_MODEL = "mock-text-only";
    const fbPlan = await readUploadedPlan(jpg, "jpg", 11);
    assert.equal(fbPlan.recognition?.engine, "cv_enhanced");
    assert.equal(fbPlan.rooms.length, 6);
  } finally {
    server.close();
    if (prevBase === undefined) delete process.env.FLOORPLAN_VISION_BASE_URL;
    else process.env.FLOORPLAN_VISION_BASE_URL = prevBase;
    if (prevModel === undefined) delete process.env.FLOORPLAN_VISION_MODEL;
    else process.env.FLOORPLAN_VISION_MODEL = prevModel;
    if (prevKey === undefined) delete process.env.FLOORPLAN_VISION_API_KEY;
    else process.env.FLOORPLAN_VISION_API_KEY = prevKey;
  }
});

test("Graceful low-confidence fallback: open hand-drawn sketch returns editable starter room instead of dead-end failure", async () => {
  const openSketchSvg = Buffer.from(`
    <svg width="600" height="450" xmlns="http://www.w3.org/2000/svg">
      <rect width="600" height="450" fill="#ffffff"/>
      <path d="M80 80 H520 M80 80 V370 M80 370 H300" stroke="#222" stroke-width="10" fill="none"/>
    </svg>
  `);
  const jpg = await sharp(openSketchSvg).jpeg({ quality: 85 }).toBuffer();
  const plan = await readUploadedPlan(jpg, "jpg", 9);
  assert.equal(plan.recognition?.engine, "cv_enhanced");
  assert.equal(plan.recognition?.confidence, "low");
  assert.ok(plan.rooms.length >= 1, "Must return editable starter room instead of 0-room dead end");
  assert.ok(plan.recognition?.sourceCrop, "Provides sourceCrop so user can draw rooms over the original image");
});

test("Scenario 5: Developer brochure JPG with huge white header, dark-green sunken garden foliage, exterior bay windows & courtyard-aware area scaling", async () => {
  const brochureSvg = Buffer.from(`
    <svg width="800" height="1000" xmlns="http://www.w3.org/2000/svg">
      <rect width="800" height="1000" fill="#fbfaf7"/>
      <!-- Large gold marketing title in top 22% -->
      <text x="400" y="120" font-size="64" font-weight="bold" fill="#8f743c" text-anchor="middle">102 m2</text>
      <!-- Indoor apartment block: y=220..600, x=180..620 -->
      <rect x="180" y="220" width="440" height="380" fill="#dadad7"/>
      <!-- Large dark-green sunken courtyard with shaded shrubs below y=600..880 -->
      <rect x="180" y="605" width="440" height="260" fill="#526942"/>
      <circle cx="240" cy="700" r="55" fill="#2d4224"/>
      <circle cx="350" cy="760" r="65" fill="#25381f"/>
      <circle cx="520" cy="720" r="60" fill="#314728"/>
      <circle cx="440" cy="660" r="40" fill="#293d22"/>
      <rect x="300" y="690" width="120" height="90" fill="#9a9894"/>
      <!-- Solid black architectural walls (5 rooms) with wide exterior bay windows & interior corner doors -->
      <g stroke="#0d0e10" stroke-width="10" stroke-linecap="square" fill="none">
        <!-- Top wall with kitchen window gap cleanly inside center bay -->
        <path d="M180 220 H390 M475 220 H620"/>
        <!-- Left & right outer walls -->
        <path d="M180 220 V600 M620 220 V600"/>
        <!-- Bottom wall with wide bay window gap on master bed & living -->
        <path d="M180 600 H230 M340 600 H420 M550 600 H620"/>
        <!-- Interior partitions with corner & mid-wall doors -->
        <path d="M360 220 V290 M360 345 V600"/>
        <path d="M510 220 V295 M510 350 V600"/>
        <path d="M180 410 H315 M510 410 H620"/>
      </g>
    </svg>
  `);
  const jpg = await sharp(brochureSvg).jpeg({ quality: 84 }).toBuffer();
  const plan = await readUploadedPlan(jpg, "jpg", 11);

  assert.equal(plan.recognition?.engine, "cv_enhanced");
  assert.ok(plan.recognition?.sourceCrop, "sourceCrop computed");
  // Verify dark green garden below y=0.60 was rejected (crop height stays on building, not extending to y=0.87)
  const crop = plan.recognition!.sourceCrop!;
  assert.ok(crop.y >= 0.19 && crop.y <= 0.25, `Expected crop.y near 0.22, got ${crop.y}`);
  assert.ok(crop.h <= 0.44, `Expected courtyard foliage excluded (crop.h <= 0.44), got ${crop.h}`);
  assert.ok(plan.rooms.length >= 5, `Expected >= 5 indoor rooms extracted, got ${plan.rooms.length}`);

  // Also verify courtyard-aware area scaling in stitchVisionFloorplan does not shrink indoor rooms
  const vlmWithCourtyard = stitchVisionFloorplan(
    {
      totalAreaM2: 100,
      areaKind: "net",
      rooms: [
        { kind: "living", label: "客厅", bbox: [300, 200, 700, 550] },
        { kind: "bedroom", label: "主卧", bbox: [100, 350, 300, 550] },
        { kind: "bedroom", label: "次卧", bbox: [700, 350, 900, 550] },
        { kind: "kitchen", label: "厨房", bbox: [100, 200, 300, 350] },
        { kind: "bathroom", label: "卫生间", bbox: [700, 200, 900, 350] },
        { kind: "courtyard", label: "下沉庭院", bbox: [100, 550, 900, 900] },
      ],
    },
    { aspect: 1.2, fallbackWidthMetres: 10, format: "jpg", targetAreaM2: 95 },
  );
  const indoorSum = vlmWithCourtyard.rooms
    .filter((r) => r.kind !== "courtyard")
    .reduce((s, r) => s + r.area, 0);
  assert.ok(
    Math.abs(indoorSum - 95) < 3,
    `Indoor rooms must scale to ~95m² without being shrunk by outdoor courtyard, got ${indoorSum}`,
  );
});
