// 繁体自动生成：npx tsx --test scripts/i18n.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { fillHant, sourceFiles } from "./fill-hant";

test("对象写法和 tr() 写法都能生成；模板里的变量不受影响；已有繁体不改", () => {
  const src = [
    `a: { en: "Group order", "zh-Hans": "同楼盘拼单，按户分开包装", "zh-Hant": "@auto", ja: "x" },`,
    "b: tr(`Quoted ${n}`, `报了 ${n} 个插座`, \"@auto\", `見積 ${n}`),",
    `c: { en: "x", "zh-Hans": "台面", "zh-Hant": "枱面（人手）", ja: "x" },`,
  ].join("\n");
  const { out, count } = fillHant(src);
  assert.equal(count, 2);
  assert.match(out, /"zh-Hant": "同樓盤拼單，按戶分開包裝"/);
  assert.match(out, /`報了 \$\{n\} 個插座`/);
  assert.match(out, /"zh-Hant": "枱面（人手）"/);
  assert.ok(!out.includes("@auto"));
});

test("源代码里没有遗留的 \"@auto\"", () => {
  const pending = sourceFiles().filter((f) => fs.readFileSync(f, "utf8").includes('"@auto"'));
  assert.deepEqual(pending, []);
});
