// 知乎信号（注入假搜索，不调用开放平台）：npx tsx --test scripts/zhihu.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { discussionFor, issueQueries, looksLikeAd, pickQuote, questionUrl, questionsFor, signalsFor } from "../src/lib/zhihuSignals";
import type { SearchItem } from "../src/lib/zhihu";
import type { ComplianceIssue, Design } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";

const long = "这是一段足够长的正文内容，用来模拟知乎回答的正文，至少四十个字才算有效，再补几个字凑够长度吧。";
const item = (title: string, votes: number, extra: Partial<SearchItem> = {}): SearchItem => ({
  Title: `${title} - 知乎`, ContentType: "Answer", ContentID: title, ContentText: long, Url: `https://www.zhihu.com/question/${votes + 100}/answer/9${votes}`,
  CommentCount: 0, VoteUpCount: votes, AuthorName: `作者${votes}`, AuthorAvatar: "", AuthorBadgeText: "", EditTime: 0, AuthorityLevel: "", ...extra,
});

test("软广识别", () => {
  assert.ok(looksLikeAd(item("海运专线", 0, { ContentText: `${long} 需要的加微信 abc123 免费报价` })));
  assert.ok(looksLikeAd(item("国内家具海运到新加坡一站式搞定", 0)));
  assert.ok(!looksLikeAd(item("我从佛山买沙发的经历", 10)));
});

test("检索词带目的地中文名", () => {
  assert.ok(issueQueries("electric", "SG")[0].includes("新加坡"));
  assert.ok(issueQueries("local", "SG").some((q) => q.includes("组屋")));
});

test("一类提示的讨论：去广告、按赞同排序取两条、没结果换下一个检索词、结果缓存", async () => {
  const calls: string[] = [];
  const search = async (q: string) => {
    calls.push(q);
    if (q === issueQueries("size", "SG")[0]) return [];
    return [item("A", 5), item("B", 50), item("广告", 999, { ContentText: `${long} 加微信咨询` }), item("C", 20), item("短", 80, { ContentText: "太短" })];
  };
  const s = (await discussionFor("size", "SG", search, null))!;
  assert.equal(s.query, issueQueries("size", "SG")[1]);
  assert.equal(s.count, 3);
  assert.deepEqual(s.top.map((x) => x.title), ["B", "C"]);
  const before = calls.length;
  await discussionFor("size", "SG", search, null);
  assert.equal(calls.length, before, "两个检索词的结果（含空结果）都已缓存，不再调用搜索");
});

test("搜索失败时跳过，不抛错；每类只查一次", async () => {
  const issues = [
    { uid: "a", itemId: "x", level: "warn", kind: "electric", message: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" } },
    { uid: "b", itemId: "y", level: "risk", kind: "electric", message: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" } },
    { uid: "c", itemId: "z", level: "warn", kind: "fragile", message: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" } },
  ] as ComplianceIssue[];
  const seen: string[] = [];
  const out = await signalsFor(issues, "MY", async (q) => {
    seen.push(q);
    if (q.includes("岩板") || q.includes("破损")) throw new Error("30001");
    return [item("电器", 3)];
  }, null);
  assert.deepEqual(out.map((s) => s.kind), ["electric"]);
  assert.equal(seen.filter((q) => q.includes("插头")).length, 1);
});

test("可以回答的问题：回答反推问题链接、推荐里只留相关标题、去重", async () => {
  assert.equal(questionUrl("https://www.zhihu.com/question/123/answer/456?utm=1"), "https://www.zhihu.com/question/123");
  assert.equal(questionUrl("https://zhuanlan.zhihu.com/p/1"), null);
  const d = { id: "zhq", createdAt: 0, market: "SG", lang: "zh-Hans", placements: [{ uid: "s", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 }], messages: [], notes: [] } as Design;
  const qs = await questionsFor(
    d,
    async () => [item("国内家具运新加坡划算吗", 1), item("国内家具运新加坡划算吗", 1), item("文章", 2, { ContentType: "Article", Url: "https://zhuanlan.zhihu.com/p/2" })],
    async () => [{ Title: "新加坡工资水平怎么样", Url: "https://www.zhihu.com/question/9" }, { Title: "新加坡组屋装修要注意什么", Url: "https://www.zhihu.com/question/8" }],
  );
  assert.deepEqual(qs.map((q) => q.url), ["https://www.zhihu.com/question/101", "https://www.zhihu.com/question/8"]);
});

test("挑原话：逐字的通过，编造的丢弃；结果缓存；直答失败不缓存", async () => {
  const real = "床架是按国内一米五乘两米做的，到了新加坡买的床垫放进去四周都空着。";
  const items = [item("床垫尺寸", 9, { ContentText: `${long}${real}` })];
  let calls = 0;
  const ok = await pickQuote("size", "q-ok", items, async () => {
    calls++;
    return JSON.stringify({ source: "S1", quote: real });
  });
  assert.equal(ok?.text, real);
  assert.equal(ok?.author, "作者9");
  await pickQuote("size", "q-ok", items, async () => {
    calls++;
    return "{}";
  });
  assert.equal(calls, 1, "第二次走缓存");
  const fake = await pickQuote("size", "q-fake", items, async () => JSON.stringify({ source: "S1", quote: "这句话原文里根本没有出现过呢真的没有" }));
  assert.equal(fake, undefined);
  let failed = 0;
  await pickQuote("size", "q-err", items, async () => {
    failed++;
    throw new Error("quota");
  });
  await pickQuote("size", "q-err", items, async () => {
    failed++;
    throw new Error("quota");
  });
  assert.equal(failed, 2, "失败不缓存，下次再试");
  let junk = 0;
  for (let i = 0; i < 2; i++)
    await pickQuote("size", "q-junk", items, async () => {
      junk++;
      return "抱歉，我无法回答";
    });
  assert.equal(junk, 1, "有回复但不是 JSON：缓存为没有原话");
});
