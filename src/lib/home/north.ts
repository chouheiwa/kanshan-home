// 指北针：north = 户型图上北方相对「图的正上方」顺时针转过的角度（0–359 度）。
// 户型图（包括内置示意户型）本身不带方位；没设置时界面按「上北」画，并提示用户按实际朝向转一下。
import type { Lang } from "./types";

/** 校验并归一到 0–359 的整数；不是数字返回 undefined */
export function normNorth(v: unknown): number | undefined {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
  return ((Math.round(n) % 360) + 360) % 360;
}

const DIRS: Record<Lang, string[]> = {
  en: ["up", "upper right", "right", "lower right", "down", "lower left", "left", "upper left"],
  "zh-Hans": ["上方", "右上方", "右方", "右下方", "下方", "左下方", "左方", "左上方"],
  "zh-Hant": ["上方", "右上方", "右方", "右下方", "下方", "左下方", "左方", "左上方"],
  ja: ["上", "右上", "右", "右下", "下", "左下", "左", "左上"],
};

/** 一句话说明北在图上的哪个方向：北在图的右上方（顺时针 45°） */
export function northText(deg: number | undefined, lang: Lang): string {
  const d = deg ?? 0;
  const dir = DIRS[lang][Math.round(d / 45) % 8];
  if (lang === "en") return `North is ${dir === "up" ? "up" : `to the ${dir}`} on the plan (${d}° clockwise)`;
  if (lang === "ja") return `北は図の${dir}（時計回り ${d}°）`;
  return lang === "zh-Hant" ? `北喺圖嘅${dir}（順時針 ${d}°）` : `北在图的${dir}（顺时针 ${d}°）`;
}

/** 给智能体：户型的朝向 */
export const northBrief = (deg?: number) => (deg === undefined ? "not set (the plan has no bearing; do not state compass directions as fact)" : `north points ${deg}° clockwise from the top of the plan`);
