// Browser-safe factory catalog routing keys, eco/safety certifications, and shared sheet estimation helpers.

export type CatalogKeyOption = {
  key: string;
  label: string;
  category: string;
};

export const MATERIAL_FACTORY_NAME = "佛山建材直采合作厂";

export const CATALOG_KEY_OPTIONS: readonly CatalogKeyOption[] = [
  { key: "Shunde Mulin Furniture", label: "佛山顺德原木/成品家具（Shunde Mulin Furniture）", category: "成品家具" },
  { key: "佛山顺德全屋定制板式厂", label: "佛山顺德全屋定制板式柜体", category: "定制柜" },
  { key: "Shunde Mulin Kids Factory", label: "成长型儿童房环保家具（Shunde Mulin Kids Factory）", category: "儿童房" },
  { key: "Foshan PetHome Craft", label: "宠物友好实木/耐抓家具（Foshan PetHome Craft）", category: "宠物家居" },
  { key: "Shenzhen PetTech Smart Works", label: "宠物智能电器与配套（Shenzhen PetTech Smart Works）", category: "宠物智能" },
  { key: "Lecong Home Studio", label: "顺德乐从极简板式/烤漆家具（Lecong Home Studio）", category: "极简板式" },
  { key: "Lecong Storage Works", label: "乐从衣柜与收纳系统（Lecong Storage Works）", category: "收纳柜" },
  { key: MATERIAL_FACTORY_NAME, label: "佛山瓷砖/岩板/人字鱼骨拼地板/系统门窗建材直采", category: "硬装建材" },
] as const;

export const FACTORY_ECO_CERT_OPTIONS = [
  "ENF",
  "F☆☆☆☆",
  "CARB-P2",
  "PUR/激光封边",
  "R15 儿童圆角",
  "防猫抓面料",
] as const;

export type FactoryEcoGrade = "ENF" | "F4_STAR" | "CARB_P2" | "E0";

export const FACTORY_ECO_GRADE_LABELS: Record<FactoryEcoGrade, string> = {
  ENF: "国标 ENF 级（≤0.025mg/m³）",
  F4_STAR: "日本 F☆☆☆☆（≤0.3mg/L）",
  CARB_P2: "北美 CARB-P2 / EPA TSCA",
  E0: "国标 E0 级（≤0.050mg/m³）",
};

/** 脱敏工艺上下文（严格零业主 PII）：供 Factory AI 副驾与核价台精准算板/审单/合单 */
export type FactoryCraftContext = {
  mepCutoutCount?: number;
  hasGasCutout?: boolean;
  hasHvacHatchConflict?: boolean;
  hasPetSafeReq?: boolean;
  hasEmbeddedCatLitter?: boolean;
  ecoGradeTarget?: string;
  floorSummary?: string[];
  targetInstallDate?: string;
  carpentryMeasured?: boolean;
  exactSheetCount?: number;
  hasCustomResizedItems?: boolean;
};

export function normalizeFactoryCatalogKey(raw: string): string {
  return raw.replace(/\s*\(sample\)\s*$/i, "").trim();
}

export function resolveFactoryCatalogKeys(factory: {
  name: string;
  catalogKey?: string | null;
  catalogKeys?: string[] | null;
}): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (v?: string | null) => {
    const clean = (v ?? "").trim();
    if (!clean) return;
    const norm = normalizeFactoryCatalogKey(clean);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    out.push(norm);
  };
  for (const k of factory.catalogKeys ?? []) push(k);
  push(factory.catalogKey);
  if (!out.length) push(factory.name);
  return out;
}

export function factoryMatchesCatalog(
  factory: { name: string; catalogKey?: string | null; catalogKeys?: string[] | null },
  targetFactory: string,
): boolean {
  const targetNorm = normalizeFactoryCatalogKey(targetFactory);
  if (!targetNorm) return false;
  const keys = resolveFactoryCatalogKeys(factory);
  const nameNorm = normalizeFactoryCatalogKey(factory.name);
  return keys.some((k) => k === targetNorm || k === targetFactory) || nameNorm === targetNorm || factory.name === targetFactory;
}
