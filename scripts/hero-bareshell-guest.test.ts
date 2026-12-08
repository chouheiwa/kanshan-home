// Item #136 regression tests:
// 1. Hide "添加房屋" inside「我的房屋 / 我的项目」when unauthenticated (!user) and show clean read-only notice card.
// 2. Pixel-matched bare-shell hero asset (1376x768) + 3-stage Bare Shell -> Laser Scan -> Final Showroom reveal synced with Liu Kanshan.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Item #136: public/showcase/hero-living-bare.jpg matches hero-living.jpg dimensions pixel-for-pixel (1376x768)", async () => {
  const finalPath = path.join(ROOT, "public/showcase/hero-living.jpg");
  const barePath = path.join(ROOT, "public/showcase/hero-living-bare.jpg");

  assert.equal(fs.existsSync(finalPath), true, "hero-living.jpg must exist");
  assert.equal(fs.existsSync(barePath), true, "hero-living-bare.jpg must exist");

  const [finalMeta, bareMeta] = await Promise.all([sharp(finalPath).metadata(), sharp(barePath).metadata()]);
  assert.equal(finalMeta.width, 1376);
  assert.equal(finalMeta.height, 768);
  assert.equal(bareMeta.width, finalMeta.width, "bare-shell width must match hero-living.jpg pixel-for-pixel");
  assert.equal(bareMeta.height, finalMeta.height, "bare-shell height must match hero-living.jpg pixel-for-pixel");
});

test("Item #136 Part 1: HomesPage hides Add-Home button & card inside #projects when !user and renders read-only guest notice card", () => {
  const src = readSrc("src/components/home/HomesPage.tsx");

  // Header add-home button is strictly gated behind {user && (...)}
  assert.match(src, /\{user\s*&&\s*\(\s*<a[\s\S]*?data-testid="projects-add-home-btn"/);
  // Grid add-home card is strictly gated behind {user ? (<a className="home-card add"...>) : (<div ... projects-guest-notice>)}
  assert.match(src, /\{user\s*\?\s*\(\s*<a[\s\S]*?className="home-card add"[\s\S]*?data-testid="projects-add-home-card"/);
  assert.match(src, /data-testid="projects-guest-notice"/);
  assert.match(src, /data-testid="projects-guest-login-btn"/);
  assert.ok(src.includes("登录后管理你的专属房屋与 3D 方案"), "guest notice title must be present");
  assert.ok(src.includes('cta: "知乎登录"'), "guest login CTA must be Zhihu-only");
});

test("Item #136 Part 2: HomesPage wires 3-stage bare-shell -> laser-scan -> final showroom animation synced with Liu Kanshan", () => {
  const src = readSrc("src/components/home/HomesPage.tsx");
  const css = readSrc("src/app/globals.css");

  assert.ok(src.includes("/showcase/hero-living-bare.jpg"), "Hero base layer must render hero-living-bare.jpg");
  assert.ok(src.includes("/showcase/hero-living.jpg"), "Hero reveal layer must render hero-living.jpg");
  assert.ok(src.includes('data-testid="hero-renovation-stage"'));
  assert.ok(src.includes('data-testid="hero-laser-beam"'));
  assert.ok(src.includes('data-testid="hero-stage-btn-1"'));
  assert.ok(src.includes('data-testid="hero-stage-btn-2"'));
  assert.ok(src.includes('data-testid="hero-stage-btn-3"'));
  assert.ok(src.includes('data-testid="hero-stage-toggle"'));

  // Exact Liu Kanshan action & speech sync across all 3 stages
  assert.match(src, /1:\s*"idle"/);
  assert.match(src, /2:\s*"laptop"/);
  assert.match(src, /3:\s*"greet"/);
  assert.ok(src.includes("这套 95㎡ 毛坯空房，交给看山帮你 6 轮对话装成精装样板间并直出实景视频～"));
  assert.ok(src.includes("正在同步生成硬装吊顶、水电点位与全屋软装摆位…"));
  assert.ok(src.includes("精装样板间落地！支持第一人称进屋逛双卫厨房、点餐桌测尺码！"));

  // Dynamic clip-path + laser beam + reduced-motion CSS guards
  assert.ok(css.includes("clip-path: inset(0 calc(100% - var(--reveal-pct, 0%)) 0 0);"));
  assert.ok(css.includes(".kh-laser-scan"));
  assert.ok(css.includes(".kh-laser-beam-line"));
  assert.ok(css.includes(".kh-guest-notice-card"));
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.kh-hero-frame\.kh-renovation-stage/);
});
