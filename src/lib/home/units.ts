// 尺寸单位：内部一律用米（m）和厘米（cm，床垫），显示时按房屋的单位换算。
// 公制：家具 210×88×80 cm，房间 4.2 m，面积 97 m²；英制：家具 82.5 × 34.5 × 31.5 in，房间 13′ 9″，面积 1,044 sq ft。
// 海运体积在美国也按立方米（CBM）计价，英制只在后面附立方英尺。
import type { Units } from "./types";

export const IN_PER_M = 39.37007874;
export const FT2_PER_M2 = 10.7639104;
export const FT3_PER_M3 = 35.3146667;

/** 房屋的单位：用户选过就用用户的，没选过按市场（美国用英制） */
export const defaultUnits = (market: string): Units => (market.toUpperCase() === "US" ? "imperial" : "metric");
export const unitsOf = (d: { units?: Units; market: string }): Units => d.units ?? defaultUnits(d.market);
export const isUnits = (v: unknown): v is Units => v === "metric" || v === "imperial";

const half = (x: number) => Math.round(x * 2) / 2;
const trim = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));

/** 家具尺寸：cm 取整；英寸取到 0.5 */
export function inchesOf(m: number) {
  return half(m * IN_PER_M);
}

/** 一个短长度（家具、门宽）：210 cm / 82.5 in */
export function fmtLen(m: number, u: Units): string {
  return u === "imperial" ? `${trim(inchesOf(m))} in` : `${Math.round(m * 100)} cm`;
}

/** 家具的宽 × 深（× 高）：210×88×80 cm / 82.5 × 34.5 × 31.5 in */
export function fmtDims(dims: number[], u: Units): string {
  return u === "imperial" ? `${dims.map((m) => trim(inchesOf(m))).join(" × ")} in` : `${dims.map((m) => Math.round(m * 100)).join("×")} cm`;
}

/** 厘米写的尺寸（床垫）：152×190 cm / 60 × 75 in */
export function fmtCm(cm: number[], u: Units): string {
  return fmtDims(cm.map((x) => x / 100), u);
}

/** 房间长度：4.2 m / 13′ 9″ */
export function fmtRoomLen(m: number, u: Units): string {
  if (u === "metric") return `${(Math.round(m * 10) / 10).toFixed(1)} m`;
  let inches = Math.round(m * IN_PER_M);
  const ft = Math.floor(inches / 12);
  inches -= ft * 12;
  return inches ? `${ft}′ ${inches}″` : `${ft}′`;
}

/** 面积：97 m² / 1,044 sq ft */
export function fmtArea(m2: number, u: Units): string {
  return u === "imperial" ? `${Math.round(m2 * FT2_PER_M2).toLocaleString("en")} sq ft` : `${Math.round(m2 * 10) / 10} m²`;
}

/** 体积：6.2 m³ / 6.2 m³ (219 ft³) */
export function fmtVolume(m3: number, u: Units): string {
  const metric = `${Math.round(m3 * 100) / 100} m³`;
  return u === "imperial" ? `${metric} (${Math.round(m3 * FT3_PER_M3).toLocaleString("en")} ft³)` : metric;
}

/** 输入框：米 ↔ 显示单位（cm 或 in） */
export const inputOf = (m: number, u: Units) => (u === "imperial" ? half(m * IN_PER_M) : Math.round(m * 100));
export const metresFrom = (v: number, u: Units) => (u === "imperial" ? v / IN_PER_M : v / 100);
export const inputUnit = (u: Units) => (u === "imperial" ? "in" : "cm");
/** 输入框的合理范围和步长（门宽、电梯尺寸） */
export const inputRange = (u: Units) => (u === "imperial" ? { min: 20, max: 120, step: 0.5 } : { min: 50, max: 300, step: 5 });

/** 大长度输入（户型总宽）：米 ↔ 米或英尺 */
export const bigInputOf = (m: number, u: Units) => (u === "imperial" ? Math.round((m * IN_PER_M / 12) * 10) / 10 : m);
export const metresFromBig = (v: number, u: Units) => (u === "imperial" ? (v * 12) / IN_PER_M : v);
export const bigUnit = (u: Units) => (u === "imperial" ? "ft" : "m");
