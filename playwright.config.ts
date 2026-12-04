import fs from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const E2E_PORT = Number(process.env.E2E_PORT || 3100);
const MOCK_LLM_PORT = Number(process.env.E2E_MOCK_LLM_PORT || 4011);
const E2E_DB = process.env.KANSHAN_DB || "/tmp/kanshan-e2e.db";
const BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

// 本地 macOS 若已安装 Google Chrome，默认直接复用，免去重复下载 200MB Chromium；CI 环境使用 Playwright 自带 Chromium
const localChrome = !process.env.CI && !process.env.PLAYWRIGHT_CHANNEL && fs.existsSync("/Applications/Google Chrome.app");
const channel = process.env.PLAYWRIGHT_CHANNEL || (localChrome ? "chrome" : undefined);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false, // 共享单一 SQLite 测试库，按文件串行更稳定
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    viewport: { width: 1280, height: 900 },
    launchOptions: {
      // 无头环境下禁用软件 WebGL（Three.js Postprocessing 在 CPU SwiftShader 下会占满主线程阻塞点击），
      // Studio 内置 SceneBoundary 会平滑降级，确保桌面/CI 交互测试秒级稳定通过；如需实测 3D 渲染可设 E2E_WEBGL=1
      args: process.env.E2E_WEBGL === "1" ? [] : ["--disable-webgl", "--disable-webgl2"],
    },
  },
  projects: [
    {
      name: "desktop",
      testIgnore: /mobile-responsive\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], ...(channel ? { channel } : {}) },
    },
    {
      name: "mobile",
      testMatch: /mobile-responsive\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        ...(channel ? { channel } : {}),
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: [
    {
      command: `PORT=${MOCK_LLM_PORT} npx tsx scripts/mock-llm.ts`,
      url: `http://127.0.0.1:${MOCK_LLM_PORT}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      // 启动已构建好的生产服务（由 npm run test:e2e 先行构建至 .next-build，秒级启动、零按需编译抖动）
      // ALLOW_E2E_JUDGE_SESSION=1 仅在本地 Playwright 测试进程启用，用于需要登录态的 Studio/MEP 等用例，生产环境永不开启
      command: `KANSHAN_DB=${E2E_DB} RATE_LIMIT=0 KANSHAN_DEMO=1 ALLOW_E2E_JUDGE_SESSION=1 ZHIHU_CLI="" ZHIHU_ACCESS_SECRET="" NEXT_DIST_DIR=.next-build LLM_BASE_URL=http://127.0.0.1:${MOCK_LLM_PORT}/v1 LLM_API_KEY=mock npx next start -p ${E2E_PORT} -H 127.0.0.1`,
      url: `${BASE_URL}/api/catalog`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
