// 接口限流：npx tsx --test scripts/rate.test.ts（内存数据库）
import assert from "node:assert/strict";
import test from "node:test";
import { clientKey, hit, limited } from "../src/lib/rateLimit";

process.env.KANSHAN_DB = ":memory:";
const L = { name: "t", limit: 3, windowMs: 60_000 };

test("固定窗口：超过上限返回剩余秒数，窗口过后重置；不同对象分开计", () => {
  const t0 = 1_000_000;
  assert.equal(hit(L, "a", t0), 0);
  assert.equal(hit(L, "a", t0 + 1), 0);
  assert.equal(hit(L, "a", t0 + 2), 0);
  assert.equal(hit(L, "a", t0 + 30_000), 30);
  assert.equal(hit(L, "b", t0 + 30_000), 0);
  assert.equal(hit(L, "a", t0 + 60_000), 0);
});

test("limited 返回 429 和 Retry-After；RATE_LIMIT=0 时不限", async () => {
  const L2 = { name: "t2", limit: 1, windowMs: 60_000 };
  assert.equal(limited([L2, "x"]), null);
  const r = limited([L2, "x"])!;
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get("Retry-After")) > 0);
  process.env.RATE_LIMIT = "0";
  assert.equal(limited([L2, "x"]), null);
  delete process.env.RATE_LIMIT;
});

test("客户端标识取 x-forwarded-for 最右端非空 IP（防止伪造最左端），TRUST_PROXY=0 时忽略代理头且清理非法字符", () => {
  assert.equal(clientKey(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } })), "10.0.0.1");
  assert.equal(clientKey(new Request("http://x", { headers: { "x-forwarded-for": " 2001:db8::1 ; bad" } })), "2001:db8::1bad");
  assert.equal(clientKey(new Request("http://x")), "local");
  process.env.TRUST_PROXY = "0";
  assert.equal(clientKey(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4" } })), "local");
  delete process.env.TRUST_PROXY;
});
