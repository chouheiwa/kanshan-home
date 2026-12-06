import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test.describe("Auth QA Hardening Regressions (P0-2, P0-3, P1-1..P1-9, P2-1..P2-6)", () => {
  test("P1-1: /factory unauthenticated gate .fp-topbar and <h1> have zero boundingBox overlap", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors = trackPageErrors(page);
    try {
      await page.goto("/factory");
      const topbar = page.locator(".fp-topbar").first();
      const heading = page.locator("h1").first();
      await expect(topbar).toBeVisible();
      await expect(heading).toBeVisible();
      await expect(heading).toContainText(/佛山合作工厂|Foshan Partner Factory/);

      const topbarBox = await topbar.boundingBox();
      const headingBox = await heading.boundingBox();
      expect(topbarBox).not.toBeNull();
      expect(headingBox).not.toBeNull();
      // Topbar bottom must be <= heading top (zero overlap!)
      expect(topbarBox!.y + topbarBox!.height).toBeLessThanOrEqual(headingBox!.y + 1);
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  test("P1-2: Homepage dark cinema navbar at 1440x900 English authenticated state has zero horizontal overlap", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors = trackPageErrors(page);
    try {
      await createJudgeSession(page);
      await page.goto("/?lang=en");
      await page.waitForSelector(".kh-nav.kh-nav-cinema.is-dark-glass");
      await expect(page.getByTestId("account-menu")).toBeVisible();
      await expect(page.getByTestId("account-judge-badge")).toBeVisible();

      // Check bounding boxes of all primary nav links and all right-side controls
      const leftLinks = page.locator(".kh-nav-links a");
      const linkCount = await leftLinks.count();
      expect(linkCount).toBeGreaterThanOrEqual(5);

      const navItems: Array<{ label: string; box: { x: number; y: number; width: number; height: number } }> = [];
      for (let i = 0; i < linkCount; i++) {
        const el = leftLinks.nth(i);
        const box = await el.boundingBox();
        const label = (await el.innerText()).trim();
        expect(box, `Nav link "${label}" must be visible`).not.toBeNull();
        navItems.push({ label, box: box! });
      }

      const rightControls = [
        { label: "lang-switch", loc: page.getByTestId("lang-switch-trigger") },
        { label: "account-menu", loc: page.getByTestId("account-menu") },
        { label: "nav-cta", loc: page.locator(".kh-nav-cta") },
      ];
      for (const rc of rightControls) {
        await expect(rc.loc).toBeVisible();
        const box = await rc.loc.boundingBox();
        expect(box, `Right control "${rc.label}" must be visible`).not.toBeNull();
        navItems.push({ label: rc.label, box: box! });
      }

      // Sort by x and verify zero horizontal overlap between any adjacent items
      const sorted = [...navItems].sort((a, b) => a.box.x - b.box.x);
      for (let i = 0; i < sorted.length - 1; i++) {
        const cur = sorted[i];
        const next = sorted[i + 1];
        expect(
          cur.box.x + cur.box.width,
          `Navbar item "${cur.label}" overlaps "${next.label}" horizontally`,
        ).toBeLessThanOrEqual(next.box.x + 1);
      }

      // No horizontal page overflow at 1440px
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(2);
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  test("P0-3: Logging out on /d/[id] immediately redirects to /login with private RFQ cleared from DOM, and multi-tab BroadcastChannel signs out sibling /d/[id] tab", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page1 = await ctx.newPage();
    const page2 = await ctx.newPage();
    const errors1 = trackPageErrors(page1);
    const errors2 = trackPageErrors(page2);

    try {
      const session = await createJudgeSession(page1);

      // Open /d/[designId] in both tabs
      await page1.goto(`/d/${session.designId}?lang=zh-Hans`);
      await expect(page1.getByTestId("account-logout-btn")).toBeVisible();
      await expect(page1.locator("body")).toContainText(/RFQ-|询价单/);

      await page2.goto(`/d/${session.designId}?lang=zh-Hans`);
      await expect(page2.getByTestId("account-logout-btn")).toBeVisible();

      // Click logout in Tab 1 -> Tab 1 immediately redirects to /login?next=...&reason=private
      await page1.getByTestId("account-logout-btn").click();
      await page1.waitForURL(/\/login\?/, { timeout: 15_000 });
      expect(page1.url()).toContain("reason=private");
      expect(page1.url()).toContain(encodeURIComponent(`/d/${session.designId}`));
      await expect(page1.locator("body")).not.toContainText("RFQ-");

      // Tab 2 receives BroadcastChannel("kanshan_auth") logout event -> also redirects immediately to /login
      await page2.waitForURL(/\/login\?/, { timeout: 15_000 });
      expect(page2.url()).toContain("reason=private");
      await expect(page2.locator("body")).not.toContainText("RFQ-");

      expect(errors1).toEqual([]);
      expect(errors2).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  test("P0-2: Foshan factory account foshan_boss is blocked from /homes/new (redirect to factory_needs_zhihu), POST /api/homes (403), and /login Owner tab hides 'Enter my homes'", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors = trackPageErrors(page);
    try {
      // 1. Sign in as foshan_boss via 2B Factory login API
      const loginRes = await page.request.post("/api/auth/login", {
        data: { username: "foshan_boss", password: process.env.DEMO_FACTORY_PASS || "Foshan2026!", remember: true },
      });
      expect(loginRes.status()).toBe(200);

      // 2. POST /api/homes MUST return HTTP 403 FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API
      const homePost = await page.request.post("/api/homes", {
        data: { name: "Factory Illegal Home", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" },
      });
      expect(homePost.status()).toBe(403);
      const homePostJson = (await homePost.json()) as { code?: string };
      expect(homePostJson.code).toBe("FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API");

      // 3. Navigating to /homes/new redirects to /login?tab=owner&reason=factory_needs_zhihu
      await page.goto("/homes/new");
      await page.waitForURL(/\/login\?/, { timeout: 15_000 });
      expect(page.url()).toContain("reason=factory_needs_zhihu");

      // 4. On /login Owner tab: must NOT show "直接进入我的房屋 →", must show boundary notice + /factory CTA + Zhihu sign-in
      await expect(page.getByTestId("factory-owner-boundary-notice")).toBeVisible();
      await expect(page.getByTestId("factory-goto-portal-btn")).toHaveAttribute("href", "/factory");
      await expect(page.getByTestId("login-zhihu-btn")).toBeVisible();
      await expect(page.locator(".login-card")).not.toContainText("直接进入我的房屋");
      await expect(page.locator(".login-card")).not.toContainText("Enter my homes");

      // 5. Factory portal itself works 100% cleanly for foshan_boss
      await page.goto("/factory");
      await expect(page.locator("body")).toContainText("佛山南海·木语整屋定制厂");

      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  test("P1-9, P1-5, P1-6 & P1-7: Unauthenticated /h/nonexistent-id-xyz returns 307 to /login, /login?claimed=1 suppresses fake toast, /login?error=unknown avoids Zhihu blame, and 0-vote share page shows feedback toggle", async ({
    browser,
    request,
  }) => {
    // 1. P1-9: Direct HTTP check without following redirects -> 307 to /login
    const noRedirect = await request.get("/h/nonexistent-id-xyz", { maxRedirects: 0 });
    expect(noRedirect.status()).toBe(307);
    const loc = noRedirect.headers()["location"] ?? "";
    expect(loc).toContain("/login");

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors = trackPageErrors(page);
    try {
      // 2. P1-5: Unauthenticated /login?claimed=1 does NOT pop fake sync toast
      await page.goto("/login?claimed=1");
      await expect(page.getByTestId("login-zhihu-btn")).toBeVisible();
      await expect(page.getByTestId("auth-claim-toast")).toHaveCount(0);

      // 3. P1-6: /login?error=custom_unknown_err shows neutral prompt, NEVER Zhihu OAuth failure copy
      await page.goto("/login?error=custom_unknown_err");
      const queryNotice = page.getByTestId("login-query-notice");
      await expect(queryNotice).toBeVisible();
      await expect(queryNotice).not.toContainText("知乎授权登录未能完成");
      await expect(queryNotice).not.toContainText("Zhihu OAuth sign-in did not complete");

      // 4. P1-7: Fresh share page at 0 votes / 0 comments still exposes comment entry & aligned CTA
      const ownerCtx = await browser.newContext();
      let sharePath = "";
      try {
        const ownerPage = await ownerCtx.newPage();
        const sess = await createJudgeSession(ownerPage);
        const shareRes = await ownerPage.request.get(`/api/designs/${sess.designId}/share`);
        expect(shareRes.status()).toBe(200);
        sharePath = ((await shareRes.json()) as { path: string }).path;
      } finally {
        await ownerCtx.close();
      }
      await page.goto(`${sharePath}?lang=zh-Hans`);
      await expect(page.getByTestId("share-viral-cta")).toHaveAttribute("href", "/?demo=1");
      await expect(page.getByTestId("share-viral-new-home")).toHaveAttribute("href", "/login?next=/homes/new");
      await expect(page.getByTestId("feedback-comment-toggle").first()).toBeVisible();

      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  test("Browser language auto-detection: fresh zh-CN visitor renders Simplified Chinese, en-US renders English, unknown fr-FR falls back to zh-Hans, and manual switch persists", async ({
    browser,
  }) => {
    // 1. Fresh visitor with zh-CN browser locale -> immediate Simplified Chinese on first paint, zero hydration warnings, no auto-lock in storage
    {
      const ctx = await browser.newContext({ locale: "zh-CN", viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      const errors = trackPageErrors(page);
      const hydrationErrors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error" && /hydrat/i.test(msg.text())) {
          hydrationErrors.push(msg.text());
        }
      });
      try {
        await page.goto("/");
        await expect(page.locator(".kh-brand-name")).toContainText("看山家装");
        await expect(page.getByTestId("lang-switch-trigger")).toContainText("简中");
        expect(await page.locator("html").getAttribute("lang")).toBe("zh-CN");
        // Auto-detection must NOT lock user's manual preference in localStorage or cookie
        const stored = await page.evaluate(() => ({
          ls: localStorage.getItem("kanshan-lang"),
          hasCookie: document.cookie.includes("kanshan_lang="),
        }));
        expect(stored.ls).toBeNull();
        expect(stored.hasCookie).toBe(false);

        // Manual switch to EN persists and overrides zh-CN browser locale after reload
        await page.getByTestId("lang-switch-trigger").click();
        await page.locator('[data-lang-option="en"]').click();
        await expect(page.locator(".kh-brand-name")).toContainText("Kanshan Home");
        await page.reload();
        await expect(page.locator(".kh-brand-name")).toContainText("Kanshan Home");
        await expect(page.getByTestId("lang-switch-trigger")).toContainText("EN");

        expect(hydrationErrors).toEqual([]);
        expect(errors).toEqual([]);
      } finally {
        await ctx.close();
      }
    }

    // 2. Fresh visitor with en-US browser locale -> immediate English on first paint
    {
      const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      const errors = trackPageErrors(page);
      try {
        await page.goto("/");
        await expect(page.locator(".kh-brand-name")).toContainText("Kanshan Home");
        await expect(page.getByTestId("lang-switch-trigger")).toContainText("EN");
        expect(await page.locator("html").getAttribute("lang")).toBe("en");
        expect(errors).toEqual([]);
      } finally {
        await ctx.close();
      }
    }

    // 3. Fresh visitor with unsupported browser locale (fr-FR) -> falls back to zh-Hans (never hardcoded en)
    {
      const ctx = await browser.newContext({ locale: "fr-FR", viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      const errors = trackPageErrors(page);
      try {
        await page.goto("/");
        await expect(page.locator(".kh-brand-name")).toContainText("看山家装");
        await expect(page.getByTestId("lang-switch-trigger")).toContainText("简中");
        expect(await page.locator("html").getAttribute("lang")).toBe("zh-CN");
        expect(errors).toEqual([]);
      } finally {
        await ctx.close();
      }
    }
  });
});
