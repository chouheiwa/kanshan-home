// Reusable Playwright auth & context-aligned API helpers.
// Always uses page.request so cookies (kanshan_auth / kanshan_sid) are shared between API calls and browser navigation!
// 2C owner flows authenticate strictly via POST /api/auth/judge-session (2C password login/register is disabled).
import { expect, type Page } from "@playwright/test";

export type E2eUser = {
  id: string;
  username: string;
  displayName?: string;
};

export type JudgeSessionResult = {
  ok: boolean;
  user: E2eUser;
  homeId: string;
  designId: string;
  orderId: string;
};

/** Create an isolated judge_<hex> session with a private cloned SG Tengah home inside `page`'s cookie jar. */
export async function createJudgeSession(
  page: Page,
  opts?: { forceNewJudge?: boolean; homeId?: string },
): Promise<JudgeSessionResult> {
  const res = await page.request.post("/api/auth/judge-session", {
    data: opts ?? {},
  });
  expect(res.ok(), `createJudgeSession failed with HTTP ${res.status()}`).toBeTruthy();
  return (await res.json()) as JudgeSessionResult;
}

/** Authenticate `page` as an isolated 2C owner sandbox (via POST /api/auth/judge-session). */
export async function loginAsOwnerSandbox(page: Page): Promise<E2eUser> {
  const res = await createJudgeSession(page);
  return res.user;
}

/** Create a test home via `page.request` so the resulting home belongs to the exact same session/user as `page`. */
export async function createHomeInContext(
  page: Page,
  data: Record<string, unknown>,
): Promise<{ home: { id: string }; design: { id: string } }> {
  const res = await page.request.post("/api/homes", { data });
  expect(res.ok(), `POST /api/homes failed with HTTP ${res.status()}`).toBeTruthy();
  return (await res.json()) as { home: { id: string }; design: { id: string } };
}
