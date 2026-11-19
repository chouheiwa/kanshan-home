// 楼盘数据（服务端）：数据库里录入的真实楼盘 + 内置示例楼盘；同 id 时数据库优先。
import { db } from "../db";
import { SAMPLE_ESTATES, type Estate, type EstateLayout } from "./estates";
import { listFloorplans } from "./floorplan";
import { validateImportedPlan } from "./importPlan";
import { validDate } from "./timeline";
import { findMarket } from "./markets";
import type { I18n } from "./types";

function stored(): Estate[] {
  return db().prepare("SELECT data FROM estates ORDER BY updated_at DESC").all().flatMap((r) => {
    try {
      return [JSON.parse(String(r.data)) as Estate];
    } catch {
      return [];
    }
  });
}

export function listEstates(): Estate[] {
  const real = stored();
  return [...real, ...SAMPLE_ESTATES.filter((s) => !real.some((r) => r.id === s.id))];
}

export function findEstate(id?: string): Estate | undefined {
  if (!id) return undefined;
  const row = db().prepare("SELECT data FROM estates WHERE id = ?").get(id);
  if (row) {
    try {
      return JSON.parse(String(row.data)) as Estate;
    } catch {}
  }
  return SAMPLE_ESTATES.find((e) => e.id === id);
}

/** 楼盘里某个户型（含导入户型） */
export function estateLayout(e: Estate, floorplanId: string): EstateLayout | undefined {
  return e.layouts.find((l) => l.floorplanId === floorplanId);
}

/** 按 id 找楼盘里导入的户型（户型预览、建房屋用） */
export function estateImportedPlan(floorplanId: string) {
  for (const e of stored()) for (const l of e.layouts) if (l.importedFloorplan && l.floorplanId === floorplanId) return l.importedFloorplan;
  return undefined;
}

const text = (v: unknown, max = 80) => (typeof v === "string" ? v.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, max) : "");

function i18n(v: unknown, field: string): I18n {
  if (typeof v === "string" && text(v)) return { en: text(v), "zh-Hans": text(v), "zh-Hant": text(v), ja: text(v) };
  const o = (v ?? {}) as Record<string, unknown>;
  const en = text(o.en);
  if (!en) throw new Error(`${field}: give at least an English name.`);
  return { en, "zh-Hans": text(o["zh-Hans"]) || en, "zh-Hant": text(o["zh-Hant"]) || text(o["zh-Hans"]) || en, ja: text(o.ja) || en };
}

/** 校验一份楼盘数据（录入脚本用）。户型要么是内置示意户型 id，要么带着导入户型。 */
export function validateEstate(input: unknown): Estate {
  const o = (input ?? {}) as Record<string, unknown>;
  const id = text(o.id, 40);
  if (!/^[a-z0-9-]{3,40}$/.test(id)) throw new Error("id: 3–40 lowercase letters, digits or hyphens.");
  const market = text(o.market, 4).toUpperCase();
  if (!findMarket(market)) throw new Error(`market: unknown "${market}".`);
  if (o.kind !== "BTO" && o.kind !== "condo") throw new Error('kind: "BTO" or "condo".');
  if (!validDate(o.keys)) throw new Error("keys: expected key-collection date like 2028-03-31.");
  if (!Array.isArray(o.layouts) || !o.layouts.length) throw new Error("layouts: at least one flat type.");
  const samples = new Set(listFloorplans().map((f) => f.id));
  const layouts: EstateLayout[] = o.layouts.slice(0, 12).map((raw, i) => {
    const l = (raw ?? {}) as Record<string, unknown>;
    const units = Number(l.units);
    if (!Number.isInteger(units) || units < 0 || units > 10000) throw new Error(`layouts[${i}].units: whole number.`);
    const flatType = i18n(l.flatType, `layouts[${i}].flatType`);
    if (l.importedFloorplan !== undefined) {
      // 校验会把 id 和名字重置成通用值；楼盘里每个户型要有自己的 id（社群统计按户型区分）和名字
      const plan = validateImportedPlan(l.importedFloorplan);
      const rawId = text((l.importedFloorplan as Record<string, unknown>).id, 60);
      plan.id = /^[a-z0-9-]{3,60}$/.test(rawId) && rawId !== "imported" ? rawId : `${id}-layout-${i + 1}`;
      const estateName = i18n(o.name, "name");
      plan.name = { en: `${estateName.en} · ${flatType.en}`, "zh-Hans": `${estateName["zh-Hans"]} · ${flatType["zh-Hans"]}`, "zh-Hant": `${estateName["zh-Hant"]} · ${flatType["zh-Hant"]}`, ja: `${estateName.ja} · ${flatType.ja}` };
      return { floorplanId: plan.id, flatType, units, importedFloorplan: plan };
    }
    const fid = text(l.floorplanId, 60);
    if (!samples.has(fid)) throw new Error(`layouts[${i}].floorplanId: unknown sample "${fid}" (or give importedFloorplan).`);
    return { floorplanId: fid, flatType, units };
  });
  if (new Set(layouts.map((l) => l.floorplanId)).size !== layouts.length) throw new Error("layouts: each flat type needs its own floor plan.");
  const source = text(o.source, 200);
  return { id, market, kind: o.kind, name: i18n(o.name, "name"), town: i18n(o.town, "town"), keys: o.keys as string, layouts, ...(source ? { source } : {}) };
}

export function saveEstate(e: Estate) {
  db().prepare("INSERT OR REPLACE INTO estates (id, market, data, updated_at) VALUES (?, ?, ?, ?)").run(e.id, e.market, JSON.stringify(e), Date.now());
}

export function deleteEstate(id: string): boolean {
  return Number(db().prepare("DELETE FROM estates WHERE id = ?").run(id).changes) > 0;
}
