// 知乎原话译文测试：缓存命中不重复调用、空结果不缓存、按语言和原文区分。
// 运行：npx tsx --test scripts/gloss.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { glossQuote } from "../src/lib/gloss";

process.env.KANSHAN_DB = ":memory:";

test("译文缓存：第二次不调用翻译；不同语言 / 原文各自缓存", async () => {
  let calls = 0;
  const fake = async (text: string, lang: string) => { calls++; return `${lang}:${text.slice(0, 10)}`; };
  const a = await glossQuote("实木家具要注意含水率，太高会发霉", "en", fake);
  const b = await glossQuote("实木家具要注意含水率，太高会发霉", "en", fake);
  assert.equal(a, b);
  assert.equal(calls, 1);
  await glossQuote("实木家具要注意含水率，太高会发霉", "ja", fake);
  assert.equal(calls, 2);
  await glossQuote("海运拼箱比整柜便宜", "en", fake);
  assert.equal(calls, 3);
});

test("空译文不缓存；空原文直接返回空", async () => {
  let calls = 0;
  const empty = async () => { calls++; return ""; };
  assert.equal(await glossQuote("测试原文", "en", empty), "");
  assert.equal(await glossQuote("测试原文", "en", empty), "");
  assert.equal(calls, 2);
  assert.equal(await glossQuote("   ", "en", empty), "");
  assert.equal(calls, 2);
});