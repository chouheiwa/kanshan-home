// Capture Real-WebGL Chromium QA screenshots for the 3D ceiling fix (Item #102).
// Boots against an already-running production server (default http://127.0.0.1:3181) with a seeded
// demo home. Usage: npx tsx scripts/capture-ceiling-qa.ts [outDir] [baseUrl]
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR =
  process.argv[2] ??
  "/Users/chouheiwa/.gemini/antigravity-cli/brain/1d1a7f8b-069a-4767-be7d-9db9471eb487/screenshots/ceiling-fix-qa";
const BASE_URL = process.argv[3] ?? "http://127.0.0.1:3181";
const META_PATH = process.env.E2E_META_PATH ?? "/tmp/kanshan-e2e-meta-3179.json";

mkdirSync(OUT_DIR, { recursive: true });

const meta = JSON.parse(readFileSync(META_PATH, "utf8")) as { demoHomeId: string };
if (!meta.demoHomeId) throw new Error(`No demoHomeId in ${META_PATH}`);

async function main() {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--enable-unsafe-swiftshader", "--use-angle=metal"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (err) => console.error("[pageerror]", String(err).slice(0, 300)));

  const shot = (name: string) => page.screenshot({ path: path.join(OUT_DIR, name), fullPage: false });
  const THEME_RE = /原木奶油|现代极简|日式侘寂|Cream|Modern|Japandi|クリーム|モダン|ジャパンディ/;

  async function waitSceneSettle(ms = 2500) {
    await page.waitForTimeout(ms);
  }

  async function expectStep(n: number) {
    await director.waitFor({ state: "visible" });
    await page.waitForFunction((step) => {
      const el = document.querySelector('[data-testid="demo-director"]');
      return el?.getAttribute("data-step") === String(step);
    }, n, { timeout: 15_000 });
  }

  // ── Demo Mode: Step 2 style cycling (modern_minimal + cream_wood) & Step 4 hard-finish ──
  await page.goto(`${BASE_URL}/`);
  await page.getByTestId("hero-guided-demo-btn").waitFor({ state: "visible", timeout: 30_000 });
  await page.getByTestId("hero-guided-demo-btn").click();
  await page.waitForURL(/\/h\/.+demo=1/);
  const director = page.getByTestId("demo-director");
  await director.waitFor({ state: "visible", timeout: 30_000 });
  await page.getByTestId("demo-spotlight-callout").waitFor({ state: "visible", timeout: 15_000 });

  // Step 2: one-click style live cycle
  await page.getByTestId("demo-next").click();
  await expectStep(2);
  await page.getByTestId("demo-live-status").waitFor({ state: "visible" });

  // Wait for modern_minimal cycle point
  await page
    .getByTestId("demo-live-status")
    .getByText(/现代极简|Modern|モダン/)
    .waitFor({ state: "visible", timeout: 30_000 })
    .catch(async () => {
      // theme names may render in mixed locale; fall back to any theme text then wait one cycle
      await page.getByTestId("demo-live-status").getByText(THEME_RE).waitFor({ state: "visible", timeout: 30_000 });
      await page.waitForTimeout(3000);
    });
  await waitSceneSettle(1800);
  await shot("01-demo-step2-modern-minimal-1440.png");

  // Wait for cream_wood cycle point
  await page
    .getByTestId("demo-live-status")
    .getByText(/原木奶油|Cream|クリーム/)
    .waitFor({ state: "visible", timeout: 45_000 })
    .catch(async () => {
      await page.waitForTimeout(6000);
    });
  await waitSceneSettle(1800);
  await shot("02-demo-step2-cream-wood-1440.png");

  // Step 3 → Step 4 (hardfinish pulse: ceilings as underside-only preview)
  await page.getByTestId("demo-next").click();
  await expectStep(3);
  await page.getByTestId("demo-next").click();
  await expectStep(4);
  await waitSceneSettle(2600);
  await shot("03-demo-step4-hardfinish-1440.png");

  // ── 720° panorama interior (real home, 3D tour mode, camera pitched up) ──
  await page.goto(`${BASE_URL}/h/${meta.demoHomeId}`);
  await page.waitForSelector("canvas", { timeout: 60_000 });
  await waitSceneSettle(2500);
  await page.locator('.wb-viewport-nav button[data-viewport="panorama"]').click();
  await page.getByRole("button", { name: /3D Room Orbit|3D 室内环视|3D 室內環視|3D 室内ビュー/ }).click();
  await page.waitForSelector("canvas", { timeout: 30_000 });
  await waitSceneSettle(2500);
  // Pitch the camera upward toward the ceiling: drag downward on the canvas
  const canvas = page.locator("canvas").first();
  const box = (await canvas.boundingBox()) ?? { x: 500, y: 300, width: 400, height: 300 };
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx, cy + Math.min(150, box.height * 0.3), { steps: 24 });
  await page.mouse.up();
  await waitSceneSettle(1600);
  await shot("04-panorama-720-ceiling-1440.png");

  // ── 1280×800: Step 2 with DemoSpotlight callout fully inside viewport ──
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${BASE_URL}/`);
  await page.getByTestId("hero-guided-demo-btn").click();
  await page.waitForURL(/\/h\/.+demo=1/);
  await director.waitFor({ state: "visible", timeout: 30_000 });
  await page.getByTestId("demo-spotlight-callout").waitFor({ state: "visible", timeout: 15_000 });
  await page.getByTestId("demo-next").click();
  await expectStep(2);
  await page.getByTestId("demo-live-status").getByText(THEME_RE).waitFor({ state: "visible", timeout: 30_000 });
  await waitSceneSettle(1800);
  // Assert callout rect fully inside viewport with 12px safe padding
  const calloutBox = await page.getByTestId("demo-spotlight-callout").boundingBox();
  if (!calloutBox) throw new Error("callout not visible at 1280×800");
  const pad = 12;
  const vw = 1280;
  const vh = 800;
  if (
    calloutBox.x < pad ||
    calloutBox.y < pad ||
    calloutBox.x + calloutBox.width > vw - pad ||
    calloutBox.y + calloutBox.height > vh - pad
  ) {
    throw new Error(
      `Callout clipped at 1280×800: ${JSON.stringify(calloutBox)} vs viewport ${vw}x${vh} pad ${pad}`,
    );
  }
  console.log(`Callout box @1280×800 OK: ${JSON.stringify(calloutBox)}`);
  await shot("05-demo-step2-1280.png");

  await browser.close();
  console.log(`QA screenshots saved to ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
