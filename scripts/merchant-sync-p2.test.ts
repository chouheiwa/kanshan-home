// 后台商家端同步升级 Commit 3（P1-6 + P2×4）专项测试：
// 覆盖：
// - P1-6: surfaceFinishes（鱼骨拼 12% / 人字拼 10% 损耗）、tiling 瓷砖与 openings 系统门窗生成佛山建材直采 RFQ 并路由至合作工厂工作台
// - P2-1 & P2-2: B2B 三语（zh-Hans / zh-Hant / en）字典与国内/海外中立化文案
// - P2-3: 统一大板张数估算公式（estimateUnifiedBoardSheets）在核价台与 Factory AI 副驾间 100% 一致
// - P2-4: CNC 套料严格按「材质 + 厚度」分组排板（9mm/18mm/25mm 绝不混排同一张大板）且零越界零重叠 + 取消前 6 件唛头截断
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";
delete process.env.LLM_API_KEY;
delete process.env.DEEPSEEK_API_KEY;

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  CNC_BOARD_LENGTH_MM,
  CNC_BOARD_WIDTH_MM,
  packCncSheets,
} from "../src/components/home/FactoryNestingViewer";
import { runCalculateTieredQuote } from "../src/lib/factoryAi";
import { DEMO_FACTORIES, ensureDemoFactoryAccounts, type CutlistPanelSpec } from "../src/lib/factoryAuth";
import {
  estimateUnifiedBoardSheets,
  MATERIAL_FACTORY_NAME,
} from "../src/lib/home/factoryCatalog";
import { loadFactoryDesk } from "../src/lib/home/factoryDesk";
import { b2bT, toB2bLang } from "../src/lib/home/factoryI18n";
import { PRESETS } from "../src/lib/home/presets";
import { buildMaterialRfq, buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";

test("P1-6: buildMaterialRfq aggregates surfaceFinishes (chevron 12% / herringbone 10%), tiling & openings and routes to Foshan material factory", async () => {
  ensureDemoFactoryAccounts();
  const preset = PRESETS[0];
  const living = preset.rooms.find((r) => r.kind === "living") ?? preset.rooms[0];
  const bedroom = preset.rooms.find((r) => r.kind === "bedroom") ?? preset.rooms[1] ?? living;

  // Design without material overrides should NOT generate a material RFQ
  const plainHome = await store.createHome({
    name: "Plain Home",
    market: "CN",
    lang: "zh-Hans",
    floorplanId: preset.id,
  });
  assert.equal(buildMaterialRfq(plainHome.design, 1), null, "plain design must not emit empty material RFQ");

  // Pure material design (0 placements, 0 cabinets) with surfaceFinishes + tiling + openings
  const matHome = await store.createHome({
    name: "佛山建材直采测试方案",
    market: "CN",
    lang: "zh-Hans",
    floorplanId: preset.id,
  });
  const updated = await store.updateDesign(matHome.design.id, (prev) => ({
    ...prev,
    placements: [],
    surfaceFinishes: {
      walls: {
        [`${living.id}:0`]: "wall-fluted-oak-slats",
      },
      floors: {
        [living.id]: "floor-chevron-oak",
        [bedroom.id]: "floor-herringbone-warm-oak",
      },
    },
    tiling: {
      rooms: {
        [living.id]: {
          material: "porcelain",
          tileW: 750,
          tileH: 1500,
          pattern: "straight",
          groutMm: 2,
          groutColor: "#d9d4cc",
          color: "#eae5dd",
          wastagePct: 10,
          pcsPerBox: 2,
        },
      },
    },
    openings: {
      items: [
        {
          id: "balcony_01",
          roomId: living.id,
          name: "南向封阳台全景窗",
          kind: "balcony_enclosure",
          profile: "al_108",
          glass: "double_lowe",
          widthMm: 4200,
          heightMm: 2200,
          sillHeightMm: 900,
          frameColor: "#2d3136",
          mullionCols: 4,
          openingSashes: 2,
          hasScreenMesh: true,
          cornerPosts: 1,
          floorLevel: 18,
          removeOldWindow: true,
          needsCrane: true,
        },
      ],
    },
  }));
  assert.ok(updated);

  const rfqs = buildRfqs(updated);
  const matRfq = rfqs.find((r) => r.factory === MATERIAL_FACTORY_NAME);
  assert.ok(matRfq, "material RFQ must be appended to buildRfqs()");
  assert.ok(matRfq.lines.some((l) => l.item.id.startsWith("MAT-SURF-") && (l.extraSpecs ?? []).some((s) => s.includes("12%"))), "chevron 12% wastage must be included");
  assert.ok(matRfq.lines.some((l) => l.item.id.startsWith("MAT-SURF-") && (l.extraSpecs ?? []).some((s) => s.includes("10%"))), "herringbone 10% wastage must be included");
  assert.ok(matRfq.lines.some((l) => l.item.id.startsWith("MAT-TILE-")), "tiling BOM boxes must be included");
  assert.ok(matRfq.lines.some((l) => l.item.id.startsWith("MAT-OPEN-") && (l.extraSpecs ?? []).some((s) => s.includes("304金刚网"))), "openings BOM with screens must be included");
  assert.ok(matRfq.requirements.some((r) => r.includes("防隐性增项")), "anti-pitfall window requirement must be present");

  // Issue token and verify loadFactoryDesk does NOT skip pure-material design
  store.rfqToken(
    updated.id,
    matRfq.no,
    snapshotRfq(matRfq, updated.market, updated.household),
    matRfq.factory,
  );
  const desk = await loadFactoryDesk([...DEMO_FACTORIES.muyu.catalogKeys]);
  const inboxHit = desk.rfqs.find((r) => r.no === matRfq.no);
  assert.ok(inboxHit, "pure-material RFQ must appear in Foshan factory inbox via multi-catalogKeys routing");
  assert.equal(inboxHit.market, "CN");
  assert.ok(inboxHit.lines.some((l) => l.id.startsWith("MAT-OPEN-")));
});

test("P2-1 & P2-2: B2B i18n supports zh-Hans (default), zh-Hant, en and neutral domestic/overseas copy", () => {
  assert.equal(toB2bLang(undefined), "zh-Hans");
  assert.equal(toB2bLang("ja"), "zh-Hans");
  assert.equal(toB2bLang("zh-Hant"), "zh-Hant");
  assert.equal(toB2bLang("en"), "en");

  // Neutral copy (no overseas-only bias in zh-Hans / zh-Hant)
  const navZh = b2bT("zh-Hans", "navRfqs");
  const kpiRfqZh = b2bT("zh-Hans", "kpiPendingRfq");
  const kpiGrpZh = b2bT("zh-Hans", "kpiGroupPool");
  assert.ok(!navZh.includes("海外"), `navRfqs should be neutral, got: ${navZh}`);
  assert.ok(!kpiRfqZh.includes("海外"), `kpiPendingRfq should be neutral, got: ${kpiRfqZh}`);
  assert.ok(!kpiGrpZh.includes("海外"), `kpiGroupPool should be neutral, got: ${kpiGrpZh}`);

  // Traditional Chinese & English translations exist and differ cleanly
  assert.equal(b2bT("zh-Hant", "navRfqs"), "詢價與同盤拼單");
  assert.equal(b2bT("en", "navRfqs"), "RFQs & Group Orders");
  assert.equal(b2bT("en", "kpiPendingRfq"), "Pending RFQs");
  assert.equal(b2bT("en", "aiCopilotBtn"), "✨ Factory AI Copilot");
});

test("P2-3: estimateUnifiedBoardSheets ensures 100% sheet-count parity between workbench cost model and Factory AI", () => {
  const sampleLines = [
    { qty: 2, size: "220×60×240" },
    { qty: 1, size: "180×50×85" },
  ];
  const fromLines = estimateUnifiedBoardSheets({ lines: sampleLines, itemCount: 3 });
  assert.ok(fromLines >= 4);

  // Exact BOM sheet count takes priority over heuristic
  const fromExact = estimateUnifiedBoardSheets({ exactSheetCount: 19, lines: sampleLines, itemCount: 3 });
  assert.equal(fromExact, 19);

  // Factory AI Tool 2 must produce identical sheet count when given same RFQ
  const aiResExact = runCalculateTieredQuote({
    targetMarginPct: 25,
    rfq: {
      no: "RFQ-TEST-01",
      token: "tok_test",
      market: "CN",
      dest: "中国大陆",
      qty: 3,
      targetCny: 28000,
      leadDays: 20,
      issuedAt: Date.now(),
      status: "new",
      urgency: "ok",
      lines: [
        { id: "CAB-1", nameCN: "主卧衣柜", qty: 2, size: "220×60×240", material: "ENF 多层实木板", color: "#fff", target: 9000, specs: [] },
        { id: "CAB-2", nameCN: "餐边柜", qty: 1, size: "180×50×85", material: "ENF 多层实木板", color: "#fff", target: 6000, specs: [] },
      ],
      tags: [],
      craftContext: { exactSheetCount: 19 },
    },
  });
  assert.equal(aiResExact.estimatedSheets, fromExact);

  const aiResHeuristic = runCalculateTieredQuote({
    targetMarginPct: 25,
    rfq: {
      no: "RFQ-TEST-02",
      token: "tok_test_2",
      market: "SG",
      dest: "新加坡",
      qty: 3,
      targetCny: 28000,
      leadDays: 20,
      issuedAt: Date.now(),
      status: "new",
      urgency: "ok",
      lines: [
        { id: "WDR-1", nameCN: "衣柜", qty: 2, size: "220×60×240", material: "ENF 多层实木板", color: "#fff", target: 9000, specs: [] },
        { id: "TV-1", nameCN: "电视柜", qty: 1, size: "180×50×85", material: "ENF 多层实木板", color: "#fff", target: 6000, specs: [] },
      ],
      tags: [],
    },
  });
  assert.equal(aiResHeuristic.estimatedSheets, fromLines);
});

test("P2-4: packCncSheets strictly separates sheets by material + thicknessMm and preserves bounds/non-overlap + unlimited crate labels", () => {
  const mixedPanels: CutlistPanelSpec[] = [
    { partCode: "WDR-SIDE", partName: "主卧衣柜立板", material: "ENF 多层实木板", thicknessMm: 18, widthMm: 580, lengthMm: 2240, qty: 4, edgeBanding: "四边 1.0mm PUR", grainLock: true, packingMark: "2F-主卧-CAB01" },
    { partCode: "WDR-BACK", partName: "主卧衣柜背板", material: "ENF 防潮背板", thicknessMm: 9, widthMm: 860, lengthMm: 2180, qty: 3, edgeBanding: "四边防潮封边", grainLock: false, packingMark: "2F-主卧-CAB02" },
    { partCode: "BED-OAK", partName: "白橡直拼床头板", material: "北美白橡木直拼板", thicknessMm: 25, widthMm: 620, lengthMm: 1800, qty: 2, edgeBanding: "R8 圆角打磨", grainLock: true, packingMark: "1F-客厅-CAB03" },
    { partCode: "KIT-CARCASS", partName: "厨柜侧板", material: "ENF 多层实木板", thicknessMm: 18, widthMm: 560, lengthMm: 820, qty: 4, edgeBanding: "四边 1.0mm PUR", grainLock: false, packingMark: "1F-厨房-CAB04" },
  ];

  const sheets = packCncSheets(mixedPanels, CNC_BOARD_WIDTH_MM, CNC_BOARD_LENGTH_MM, 4);
  assert.ok(sheets.length >= 3, "3 distinct material+thickness groups must occupy at least 3 distinct sheets");

  const seenGroups = new Set<string>();
  for (const sheet of sheets) {
    assert.ok(sheet.materialGroup.length > 0);
    seenGroups.add(`${sheet.materialGroup}|${sheet.thicknessMm}`);
    // Every panel on the same sheet MUST share identical material & thicknessMm
    const first = sheet.panels[0];
    assert.ok(first);
    for (const p of sheet.panels) {
      assert.equal(p.thicknessMm, sheet.thicknessMm, `sheet #${sheet.sheetIndex} mixed thickness ${p.thicknessMm} vs ${sheet.thicknessMm}`);
      assert.equal(p.material.trim().toLowerCase(), first.material.trim().toLowerCase(), `sheet #${sheet.sheetIndex} mixed material`);
      assert.ok(p.x >= 0 && p.y >= 0);
      assert.ok(p.x + p.spanX <= CNC_BOARD_LENGTH_MM);
      assert.ok(p.y + p.spanY <= CNC_BOARD_WIDTH_MM);
    }
    // Pairwise non-overlap check
    for (let i = 0; i < sheet.panels.length; i++) {
      for (let j = i + 1; j < sheet.panels.length; j++) {
        const a = sheet.panels[i];
        const b = sheet.panels[j];
        const separated =
          a.x + a.spanX <= b.x ||
          b.x + b.spanX <= a.x ||
          a.y + a.spanY <= b.y ||
          b.y + b.spanY <= a.y;
        assert.ok(separated, `overlap on sheet #${sheet.sheetIndex}: ${a.uid} vs ${b.uid}`);
      }
    }
  }
  assert.equal(seenGroups.size, 3, "expected 3 distinct material+thickness groups (18mm, 9mm, 25mm)");

  // Verify crateLabels no longer truncates at .slice(0, 6)
  const viewerSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/home/FactoryNestingViewer.tsx"),
    "utf8",
  );
  assert.ok(!viewerSrc.includes("uniqueMarks.values()].slice(0, 6)"), "crateLabels must not truncate at 6");
  assert.ok(viewerSrc.includes("toggle-all-crate-labels"), "must expose expand-all toggle for >6 crate labels");
});
