import { DEFAULT_ACCESS, type Access } from "./types";

/** 校验界面传来的送货尺寸（米），超出范围的值忽略。 */
export function mergeAccess(current: Access | undefined, input: Record<string, unknown>): Access {
  const a = { ...DEFAULT_ACCESS, ...current };
  for (const k of Object.keys(DEFAULT_ACCESS) as (keyof Access)[]) {
    const v = Number(input[k]);
    if (Number.isFinite(v) && v > 0.3 && v < 5) a[k] = Math.round(v * 100) / 100;
  }
  return a;
}
