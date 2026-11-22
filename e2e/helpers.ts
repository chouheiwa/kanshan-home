import fs from "node:fs";
import type { Page } from "@playwright/test";
import { E2E_META_PATH, type E2eMeta } from "./global-setup";

export function readMeta(): E2eMeta {
  return JSON.parse(fs.readFileSync(E2E_META_PATH, "utf8")) as E2eMeta;
}

/** 收集页面未捕获运行时异常（过滤无头环境偶发的 WebGL context loss 非业务日志） */
export function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => {
    const msg = String(err?.message ?? err);
    if (/WebGL|context lost/i.test(msg)) return;
    errors.push(msg);
  });
  return errors;
}
