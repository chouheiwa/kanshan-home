// Item #161 Wave 3: Whole-Home Effective Storage Volume (m³) & Net-Floor-Area Storage Ratio (Target >= 12%) Engine.
// Pure TypeScript, browser- & server-safe, 4-language localized recommendations with one-click cabinet fill presets.
import type { CabinetKind, CabinetSettings, CabinetSpec } from "./cabinet/types";
import { findItem } from "./catalog";
import { tr } from "./electric/labels";
import type { Floorplan, Household, I18n, Placement, Room } from "./types";

export const GOLDEN_STORAGE_RATIO_PCT = 12;
/** Industry equivalent factor (m) translating effective cabinet volume (m³) into usable storage area (㎡): ~14.4 m³ meets 12% on a 100㎡ home. */
export const STORAGE_EQUIV_HEIGHT_M = 1.2;

export type StorageNeedProfile = {
  adults: number;
  kids: number;
  shoePairs: number;
  seasonalBeddingSets: number;
  kidsBooksToyBins: number;
};

export type StorageCategoryId =
  | "entryway_shoes"
  | "wardrobe_bedding"
  | "dining_kitchen"
  | "kids_books_toys"
  | "laundry_housekeeping";

export type StorageCategoryStatus = "ok" | "tight" | "shortage";

export type StorageCategoryReport = {
  id: StorageCategoryId;
  label: I18n;
  currentM3: number;
  requiredM3: number;
  deficitM3: number;
  pct: number;
  status: StorageCategoryStatus;
  recommendedPresetId: string;
  recommendedLabel: I18n;
  targetRoomKinds: Room["kind"][];
  itemCount: number;
};

export type StorageAuditReport = {
  usableAreaM2: number;
  profile: StorageNeedProfile;
  cabinetCount: number;
  storageFurnitureCount: number;
  totalEffectiveVolumeM3: number;
  totalRequiredVolumeM3: number;
  totalDeficitM3: number;
  equivalentStorageAreaM2: number;
  storageRatioPct: number;
  goldenTargetPct: number;
  meetsGoldenRatio: boolean;
  gradeLabel: I18n;
  categories: StorageCategoryReport[];
};

const CABINET_EFFICIENCY: Record<CabinetKind, number> = {
  wardrobe: 0.84,
  kitchen_base: 0.76,
  kitchen_wall: 0.82,
  kitchen_tall: 0.8,
  entryway: 0.8,
  tv_wall: 0.65,
  sideboard: 0.72,
  balcony_laundry: 0.56,
  bath_vanity: 0.7,
  bay_window_desk: 0.62,
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Derive sensible default storage-need profile from Household settings (with family-with-kids friendly fallbacks). */
export function defaultStorageNeedProfile(household?: Household): StorageNeedProfile {
  const members = household?.members ?? [];
  let adults = 0;
  let kids = 0;
  if (members.length > 0) {
    for (const m of members) {
      if (m.age === "infant" || m.age === "child" || m.age === "teen") kids += 1;
      else adults += 1;
    }
  } else {
    const people = household?.people ?? 3;
    adults = Math.max(1, Math.min(2, people));
    kids = Math.max(0, people - adults);
  }
  adults = clamp(adults || 2, 1, 8);
  kids = clamp(kids, 0, 6);
  const shoePairs = clamp(household?.shoes ?? adults * 12 + kids * 8, 6, 200);
  const seasonalBeddingSets = clamp(Math.max(3, (adults + kids) * 2), 1, 24);
  const kidsBooksToyBins = clamp(kids > 0 ? kids * 6 : 2, 0, 30);

  return {
    adults,
    kids,
    shoePairs,
    seasonalBeddingSets,
    kidsBooksToyBins,
  };
}

/** Compute gross & effective internal storage volume (m³) and footprint (㎡) for a single custom cabinet. */
export function computeCabinetEffectiveVolumeM3(spec: CabinetSpec): {
  grossM3: number;
  effectiveM3: number;
  footprintM2: number;
} {
  const wM = spec.widthMm / 1000;
  const hM = spec.heightMm / 1000;
  const dM = spec.depthMm / 1000;
  let grossM3 = wM * hM * dM;
  let footprintM2 = wM * dM;

  if (spec.cornerWingMm && spec.cornerWingMm >= 600) {
    const wingM = spec.cornerWingMm / 1000;
    const wingD = Math.min(dM, 0.55);
    grossM3 += wingM * hM * wingD;
    footprintM2 += wingM * wingD;
  }

  const eff = CABINET_EFFICIENCY[spec.kind] ?? 0.72;
  return {
    grossM3: r2(grossM3),
    effectiveM3: r2(grossM3 * eff),
    footprintM2: r2(footprintM2),
  };
}

function classifyCabinetCategory(spec: CabinetSpec, fp: Floorplan): StorageCategoryId {
  if (spec.kind === "entryway") return "entryway_shoes";
  if (spec.kind === "wardrobe") return "wardrobe_bedding";
  if (spec.kind === "kitchen_base" || spec.kind === "kitchen_wall" || spec.kind === "kitchen_tall" || spec.kind === "sideboard") {
    return "dining_kitchen";
  }
  if (spec.kind === "balcony_laundry" || spec.kind === "bath_vanity") {
    return "laundry_housekeeping";
  }
  if (spec.kind === "bay_window_desk") {
    const room = fp.rooms.find((r) => r.id === spec.roomId);
    if (room && (room.kind === "bedroom" || room.kind === "study")) return "kids_books_toys";
    return "wardrobe_bedding";
  }
  // tv_wall splits into living/kids/housekeeping storage — attribute primarily to kids_books_toys / living misc
  return "kids_books_toys";
}

function storageFurnitureContribution(
  p: Placement,
  fp: Floorplan,
): { category: StorageCategoryId; effectiveM3: number } | null {
  const item = findItem(p.itemId);
  if (!item) return null;
  const cat = item.category;
  const shape = item.shape;
  const isStorage =
    shape === "wardrobe" ||
    shape === "cabinet" ||
    shape === "shelf" ||
    shape === "nightstand" ||
    cat === "wardrobe" ||
    cat === "shoe_cabinet" ||
    cat === "tv_cabinet" ||
    cat === "sideboard" ||
    cat === "bookcase" ||
    cat === "storage" ||
    p.itemId.startsWith("KID-SHF");
  if (!isStorage) return null;

  const w = p.customSize?.w ?? item.w;
  const d = p.customSize?.d ?? item.d;
  const h = p.customSize?.h ?? item.h;
  const grossM3 = w * d * h;
  const eff = shape === "wardrobe" ? 0.8 : shape === "shelf" ? 0.65 : shape === "nightstand" ? 0.55 : 0.72;
  const effectiveM3 = r2(grossM3 * eff);

  let category: StorageCategoryId = "wardrobe_bedding";
  if (cat === "shoe_cabinet") category = "entryway_shoes";
  else if (cat === "sideboard") category = "dining_kitchen";
  else if (p.itemId.startsWith("KID-SHF") || cat === "bookcase" || shape === "shelf" || cat === "tv_cabinet") {
    category = "kids_books_toys";
  } else if (shape === "wardrobe" || shape === "nightstand") {
    category = "wardrobe_bedding";
  } else {
    const room = fp.rooms.find((r) => r.id === p.roomId);
    if (room?.kind === "kitchen" || room?.kind === "dining") category = "dining_kitchen";
    else if (room?.kind === "balcony" || room?.kind === "laundry" || room?.kind === "bathroom") category = "laundry_housekeeping";
    else if (room?.kind === "genkan") category = "entryway_shoes";
    else category = "laundry_housekeeping";
  }

  return { category, effectiveM3 };
}

/**
 * Audit whole-home effective storage volume (m³) and net-area storage ratio (%) against the 12% golden benchmark,
 * plus 5-zone family demand matching with one-click preset suggestions.
 */
export function auditWholeHomeStorage(input: {
  fp: Floorplan;
  cabinets?: CabinetSettings;
  placements?: Placement[];
  household?: Household;
  profileOverrides?: Partial<StorageNeedProfile>;
}): StorageAuditReport {
  const { fp, cabinets, placements, household, profileOverrides } = input;
  const baseProfile = defaultStorageNeedProfile(household);
  const profile: StorageNeedProfile = {
    adults: clamp(Math.round(profileOverrides?.adults ?? baseProfile.adults), 1, 8),
    kids: clamp(Math.round(profileOverrides?.kids ?? baseProfile.kids), 0, 6),
    shoePairs: clamp(Math.round(profileOverrides?.shoePairs ?? baseProfile.shoePairs), 6, 200),
    seasonalBeddingSets: clamp(Math.round(profileOverrides?.seasonalBeddingSets ?? baseProfile.seasonalBeddingSets), 1, 24),
    kidsBooksToyBins: clamp(Math.round(profileOverrides?.kidsBooksToyBins ?? baseProfile.kidsBooksToyBins), 0, 30),
  };

  const usableAreaM2 = r2(
    Math.max(
      18,
      fp.rooms
        .filter((r) => r.kind !== "void" && r.kind !== "stairwell")
        .reduce((s, r) => s + Math.max(0, r.area), 0),
    ),
  );

  // Required volume per functional zone (m³)
  const requiredByCat: Record<StorageCategoryId, number> = {
    entryway_shoes: r2(0.45 + profile.shoePairs * 0.022 + profile.adults * 0.14),
    wardrobe_bedding: r2(profile.adults * 2.1 + profile.kids * 1.15 + profile.seasonalBeddingSets * 0.24),
    dining_kitchen: r2(1.45 + (profile.adults + profile.kids) * 0.58),
    kids_books_toys: r2(0.6 + profile.kids * 0.55 + profile.kidsBooksToyBins * 0.16),
    laundry_housekeeping: r2(1.15 + (profile.adults + profile.kids) * 0.2),
  };

  const currentByCat: Record<StorageCategoryId, number> = {
    entryway_shoes: 0,
    wardrobe_bedding: 0,
    dining_kitchen: 0,
    kids_books_toys: 0,
    laundry_housekeeping: 0,
  };
  const countByCat: Record<StorageCategoryId, number> = {
    entryway_shoes: 0,
    wardrobe_bedding: 0,
    dining_kitchen: 0,
    kids_books_toys: 0,
    laundry_housekeeping: 0,
  };

  const cabItems = cabinets?.items ?? [];
  for (const spec of cabItems) {
    const vol = computeCabinetEffectiveVolumeM3(spec);
    const cat = classifyCabinetCategory(spec, fp);
    currentByCat[cat] = r2(currentByCat[cat] + vol.effectiveM3);
    countByCat[cat] += 1;
  }

  let storageFurnitureCount = 0;
  for (const p of placements ?? []) {
    const contrib = storageFurnitureContribution(p, fp);
    if (!contrib) continue;
    storageFurnitureCount += 1;
    currentByCat[contrib.category] = r2(currentByCat[contrib.category] + contrib.effectiveM3);
    countByCat[contrib.category] += 1;
  }

  const meta: Record<
    StorageCategoryId,
    { label: I18n; presetId: string; recLabel: I18n; targetRooms: Room["kind"][] }
  > = {
    entryway_shoes: {
      label: tr("Entryway Shoes & Coats", "玄关鞋柜 / 次净衣", "玄關鞋櫃 / 外套區", "玄関シューズ・コート"),
      presetId: "entryway_shoe_1400",
      recLabel: tr("Add Entryway Shoe Cabinet", "一键补齐玄关鞋柜", "一鍵補齊玄關鞋櫃", "玄関シューズ収納を追加"),
      targetRooms: ["genkan", "living", "other"],
    },
    wardrobe_bedding: {
      label: tr("Wardrobes & Seasonal Bedding", "衣物被褥收纳", "衣物被褥收納", "衣類・季節布団収納"),
      presetId: "wardrobe_master_2400",
      recLabel: tr("Add Full-Height Wardrobe", "一键补齐顶天衣柜", "一鍵補齊頂天衣櫃", "壁面ワードローブを追加"),
      targetRooms: ["bedroom"],
    },
    dining_kitchen: {
      label: tr("Dining Sideboard & Pantry", "餐厨干货 / 水吧台", "餐廚乾貨 / 水吧台", "ダイニング・食品庫"),
      presetId: "sideboard_waterbar_1800",
      recLabel: tr("Add Sideboard Water Bar", "一键补齐餐边柜", "一鍵補齊餐邊櫃", "水バー付餐辺櫃を追加"),
      targetRooms: ["dining", "living", "kitchen"],
    },
    kids_books_toys: {
      label: tr("Kids' Books, Toys & Study", "儿童玩具绘本 / 书桌", "兒童玩具繪本 / 書桌", "絵本・おもちゃ・学習収納"),
      presetId: "bay_window_desk_1800",
      recLabel: tr("Add Bay-Window Desk Unit", "一键补齐飘窗书桌柜", "一鍵補齊飄窗書桌櫃", "出窓デスク収納を追加"),
      targetRooms: ["bedroom", "study", "living"],
    },
    laundry_housekeeping: {
      label: tr("Balcony Laundry & Bath Care", "家政杂物 / 阳台卫浴", "家政雜物 / 陽台衛浴", "家事・洗乾・洗面収納"),
      presetId: "balcony_laundry_1800",
      recLabel: tr("Add Balcony Laundry Unit", "一键补齐阳台家政柜", "一鍵補齊陽台家政櫃", "バルコニー家事収納を追加"),
      targetRooms: ["balcony", "laundry", "bathroom", "living"],
    },
  };

  const categoryOrder: StorageCategoryId[] = [
    "entryway_shoes",
    "wardrobe_bedding",
    "dining_kitchen",
    "kids_books_toys",
    "laundry_housekeeping",
  ];

  const categories: StorageCategoryReport[] = categoryOrder.map((id) => {
    const currentM3 = r2(currentByCat[id]);
    const requiredM3 = r2(requiredByCat[id]);
    const deficitM3 = r2(Math.max(0, requiredM3 - currentM3));
    const pct = requiredM3 > 0 ? Math.min(150, Math.round((currentM3 / requiredM3) * 100)) : 100;
    const status: StorageCategoryStatus = pct >= 95 ? "ok" : pct >= 65 ? "tight" : "shortage";
    const m = meta[id];
    return {
      id,
      label: m.label,
      currentM3,
      requiredM3,
      deficitM3,
      pct,
      status,
      recommendedPresetId: m.presetId,
      recommendedLabel: m.recLabel,
      targetRoomKinds: m.targetRooms,
      itemCount: countByCat[id],
    };
  });

  const totalEffectiveVolumeM3 = r2(categories.reduce((s, c) => s + c.currentM3, 0));
  const totalRequiredVolumeM3 = r2(categories.reduce((s, c) => s + c.requiredM3, 0));
  const totalDeficitM3 = r2(Math.max(0, totalRequiredVolumeM3 - totalEffectiveVolumeM3));
  const equivalentStorageAreaM2 = r2(totalEffectiveVolumeM3 / STORAGE_EQUIV_HEIGHT_M);
  const storageRatioPct = r2((equivalentStorageAreaM2 / usableAreaM2) * 100);
  const meetsGoldenRatio = storageRatioPct >= GOLDEN_STORAGE_RATIO_PCT;

  const gradeLabel: I18n =
    storageRatioPct >= 14
      ? tr("Abundant (Family-Ready)", "充裕达标（有娃入住不乱）", "充裕達標（有娃入住唔亂）", "余裕十分（子育て家庭快適）")
      : storageRatioPct >= GOLDEN_STORAGE_RATIO_PCT
        ? tr("Meets ≥12% Golden Line", "达到 ≥12% 黄金储物线", "達到 ≥12% 黃金儲物線", "12%黄金基準達成")
        : storageRatioPct >= 8
          ? tr("Tight — Add 1–2 Key Units", "偏紧 — 建议补 1–2 组高频柜", "偏緊 — 建議補 1–2 組高頻櫃", "やや不足 — 1〜2点追加推奨")
          : tr("Shortage — Risk of Clutter", "明显不足 — 入住后易杂乱", "明顯不足 — 入住後易雜亂", "収納不足 — 増設を強く推奨");

  return {
    usableAreaM2,
    profile,
    cabinetCount: cabItems.length,
    storageFurnitureCount,
    totalEffectiveVolumeM3,
    totalRequiredVolumeM3,
    totalDeficitM3,
    equivalentStorageAreaM2,
    storageRatioPct,
    goldenTargetPct: GOLDEN_STORAGE_RATIO_PCT,
    meetsGoldenRatio,
    gradeLabel,
    categories,
  };
}
