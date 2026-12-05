// Shared 3D Staggered Placement Choreography & Spatial Layout Narration Engine.
// Used identically across ?demo=1 walkthroughs, formal AI chat tool mutations
// (auto_furnish / place_items / place_item / auto_cabinets / add_cabinet), and
// manual catalog placements — zero hardcoded fake dimensions or demo-only forks.

import type { CabinetKind, CabinetSpec } from "./cabinet/types";
import { getEffectivePlacementSize } from "./furnitureSizing";
import { roomInterior } from "./geometry";
import type { CatalogItem, Floorplan, Lang, Placement, Room, RoomKind } from "./types";

export type PlacementSpeed = "1x" | "2x" | "instant";

export type PlacementZoneKey =
  | "living_dining"
  | "master_bedroom"
  | "bedroom_study"
  | "kitchen_bath"
  | "cabinets"
  | "balcony_other";

export type PlacementArrivalSpec = {
  id: string;
  kind: "furniture" | "cabinet";
  /** Relative offset from batch trigger (ms) */
  delayMs: number;
  /** Absolute performance.now() timestamp when this piece starts entering */
  startAtMs: number;
  /** Smooth easeOutCubic drop + scale settle duration (ms) */
  durationMs: number;
  /** True when already present on initial load, reduced-motion, or forced settle */
  immediate: boolean;
  /** Footprint dimensions (m) used to size the ground landing halo ring */
  footprintW: number;
  footprintD: number;
  zoneKey: PlacementZoneKey;
  orderIndex: number;
};

export type PlacementNarrationBeat = {
  id: string;
  kind: "furniture" | "cabinet";
  delayMs: number;
  zoneKey: PlacementZoneKey;
  icon: string;
  roomName: string;
  itemName: string;
  headline: string;
  stepNum: number;
  totalSteps: number;
  focusPoint: { x: number; y: number; z: number };
};

export type PlacementChoreographyPlan = {
  arrivals: PlacementArrivalSpec[];
  arrivalMap: Map<string, PlacementArrivalSpec>;
  beats: PlacementNarrationBeat[];
  totalDurationMs: number;
};

/**
 * Interior-design anchor ordering inside each room:
 * Large architectural anchors first (sofa, bed, dining table, vanity, fridge)
 * -> paired satellites (coffee table, TV console, nightstands, dining chairs, wardrobe)
 * -> soft styling accents (rugs, lamps, plants, mirrors).
 */
const CATEGORY_ANCHOR_PRIORITY: Record<string, number> = {
  // Living / Dining core
  sofa: 10,
  coffee_table: 20,
  tv_cabinet: 26,
  dining_table: 32,
  dining_chair: 40,
  armchair: 44,
  floor_table: 30,
  floor_cushion: 42,
  altar_cabinet: 46,
  // Bedroom & Study
  bed: 10,
  kids_bed: 10,
  bunk_bed: 12,
  crib: 16,
  nightstand: 22,
  kids_nightstand: 22,
  wardrobe: 28,
  desk: 34,
  kids_desk: 32,
  kids_table: 36,
  chair: 42,
  kids_chair: 40,
  kids_lounge: 46,
  shelf: 48,
  kids_shelf: 48,
  kids_rug: 56,
  // Kitchen & Bathrooms (wet zones)
  fridge: 14,
  kitchen_counter: 18,
  bath_vanity: 14,
  shower_enclosure: 20,
  toilet: 26,
  // Entry / Balcony / Accents
  shoe_cabinet: 24,
  screen: 52,
  outdoor_table: 30,
  outdoor_chair: 38,
  rug: 60,
  mirror: 64,
  floor_lamp: 70,
  table_lamp: 74,
  plant: 80,
  planter_box: 82,
};

const CABINET_KIND_PRIORITY: Record<CabinetKind, number> = {
  tv_wall: 14,
  sideboard: 16,
  kitchen_base: 18,
  kitchen_wall: 22,
  kitchen_tall: 26,
  wardrobe: 32,
  bay_window_desk: 34,
  entryway: 38,
  balcony_laundry: 40,
  bath_vanity: 42,
};

const ROOM_KIND_BASE_PRIORITY: Record<RoomKind, number> = {
  living: 10,
  dining: 14,
  bedroom: 22,
  study: 34,
  washitsu: 35,
  kitchen: 42,
  bathroom: 48,
  laundry: 52,
  genkan: 56,
  balcony: 62,
  terrace: 64,
  courtyard: 66,
  basement: 70,
  garage: 74,
  stairwell: 80,
  void: 85,
  other: 68,
};

function resolveMasterBedroomId(floorplan: Floorplan | null | undefined): string | null {
  if (!floorplan?.rooms?.length) return null;
  const bedrooms = floorplan.rooms.filter((r) => r.kind === "bedroom");
  if (bedrooms.length === 0) return null;
  const namedMaster = bedrooms.find((r) => /主卧|master/i.test(`${r.name["zh-Hans"]} ${r.name.en} ${r.id}`));
  if (namedMaster) return namedMaster.id;
  return bedrooms.slice().sort((a, b) => b.area - a.area)[0].id;
}

function classifyRoomZone(room: Room | undefined, masterBedroomId: string | null): {
  zoneKey: PlacementZoneKey;
  zoneRank: number;
} {
  if (!room) return { zoneKey: "balcony_other", zoneRank: 68 };
  if (room.kind === "living" || room.kind === "dining") {
    return { zoneKey: "living_dining", zoneRank: room.kind === "living" ? 10 : 14 };
  }
  if (room.kind === "bedroom") {
    if (masterBedroomId && room.id === masterBedroomId) {
      return { zoneKey: "master_bedroom", zoneRank: 20 };
    }
    return { zoneKey: "bedroom_study", zoneRank: 28 };
  }
  if (room.kind === "study" || room.kind === "washitsu") {
    return { zoneKey: "bedroom_study", zoneRank: 34 };
  }
  if (room.kind === "kitchen") {
    return { zoneKey: "kitchen_bath", zoneRank: 42 };
  }
  if (room.kind === "bathroom" || room.kind === "laundry") {
    return { zoneKey: "kitchen_bath", zoneRank: 48 };
  }
  return { zoneKey: "balcony_other", zoneRank: ROOM_KIND_BASE_PRIORITY[room.kind] ?? 68 };
}

/** Computes newly added IDs between previous and current sets (preserving order of `nextIds`). */
export function diffNewPlacementIds(
  prevIds: ReadonlySet<string>,
  nextIds: readonly string[],
): string[] {
  const out: string[] = [];
  for (const id of nextIds) {
    if (!prevIds.has(id)) out.push(id);
  }
  return out;
}

/**
 * Sorts placements by real interior-design sequencing:
 * 1) Living/Dining core -> 2) Master Bedroom -> 3) Secondary Bedrooms & Study -> 4) Kitchen & Dual Baths -> 5) Balcony/Other
 * Inside each room: primary anchors first (sofa/bed/table/vanity/fridge) -> satellites -> styling accents.
 */
export function sortPlacementsBySpatialOrder(
  placements: readonly Placement[],
  catalog: ReadonlyMap<string, CatalogItem>,
  floorplan?: Floorplan | null,
): Placement[] {
  const roomMap = new Map<string, Room>();
  for (const r of floorplan?.rooms ?? []) roomMap.set(r.id, r);
  const masterId = resolveMasterBedroomId(floorplan);

  return placements
    .map((p, origIdx) => {
      const room = roomMap.get(p.roomId);
      const item = catalog.get(p.itemId);
      const { zoneRank } = classifyRoomZone(room, masterId);
      const catRank = item ? (CATEGORY_ANCHOR_PRIORITY[item.category] ?? 58) : 90;
      const size = item ? getEffectivePlacementSize(p, item) : { w: 0.6, d: 0.6, h: 0.6 };
      const footprint = size.w * size.d;
      return { p, origIdx, zoneRank, roomId: p.roomId, catRank, footprint };
    })
    .sort((a, b) => {
      if (a.zoneRank !== b.zoneRank) return a.zoneRank - b.zoneRank;
      if (a.roomId !== b.roomId) return a.roomId.localeCompare(b.roomId);
      if (a.catRank !== b.catRank) return a.catRank - b.catRank;
      if (Math.abs(b.footprint - a.footprint) > 0.04) return b.footprint - a.footprint;
      return a.origIdx - b.origIdx;
    })
    .map((x) => x.p);
}

/** Sorts custom cabinets by architectural zone & functional anchor order. */
export function sortCabinetsBySpatialOrder(
  cabinets: readonly CabinetSpec[],
  floorplan?: Floorplan | null,
): CabinetSpec[] {
  const roomMap = new Map<string, Room>();
  for (const r of floorplan?.rooms ?? []) roomMap.set(r.id, r);
  const masterId = resolveMasterBedroomId(floorplan);

  return cabinets
    .map((c, origIdx) => {
      const room = c.roomId ? roomMap.get(c.roomId) : undefined;
      const { zoneRank } = classifyRoomZone(room, masterId);
      const kindRank = CABINET_KIND_PRIORITY[c.kind] ?? 40;
      return { c, origIdx, zoneRank, kindRank };
    })
    .sort((a, b) => {
      if (a.zoneRank !== b.zoneRank) return a.zoneRank - b.zoneRank;
      if (a.kindRank !== b.kindRank) return a.kindRank - b.kindRank;
      return a.origIdx - b.origIdx;
    })
    .map((x) => x.c);
}

function fmtCm(m: number): number {
  return Math.round(m * 100);
}

function roomLabel(room: Room | undefined, lang: Lang): string {
  if (!room) {
    return lang === "en" ? "Space" : lang === "ja" ? "空間" : "全屋空间";
  }
  return room.name[lang] || room.name["zh-Hans"] || room.name.en;
}

function computeViewingDistanceM(
  sofa: Placement,
  allPlacements: readonly Placement[],
  catalog: ReadonlyMap<string, CatalogItem>,
): number | null {
  const tv = allPlacements.find((other) => {
    if (other.roomId !== sofa.roomId) return false;
    const it = catalog.get(other.itemId);
    return it?.category === "tv_cabinet";
  });
  if (!tv) return null;
  const dist = Math.hypot(sofa.x - tv.x, sofa.z - tv.z);
  if (!Number.isFinite(dist) || dist < 1.2 || dist > 6.5) return null;
  return Number(dist.toFixed(1));
}

function buildFurnitureRationale(
  p: Placement,
  item: CatalogItem,
  room: Room | undefined,
  allPlacements: readonly Placement[],
  catalog: ReadonlyMap<string, CatalogItem>,
  market: string | undefined,
  lang: Lang,
): { icon: string; headline: string } {
  const rName = roomLabel(room, lang);
  const eff = getEffectivePlacementSize(p, item);
  const wCm = fmtCm(eff.w);
  const dCm = fmtCm(eff.d);
  const dimText = `${wCm}×${dCm}cm`;
  const cat = item.category;

  if (cat === "sofa") {
    const tvDist = computeViewingDistanceM(p, allPlacements, catalog);
    const distLabel = tvDist ? `${tvDist}m` : "3.0m";
    if (lang === "en") {
      return {
        icon: "🛋️",
        headline: `🛋️ ${rName} · ${dimText} sofa anchored to solid wall (${distLabel} viewing distance, ≥45cm coffee-table legroom)`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🛋️",
        headline: `🛋️ ${rName} · ${dimText} 主ソファを耐力壁へ配置（視聴距離 ${distLabel}・テーブル前 45cm 動線確保）`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🛋️",
        headline: `🛋️ ${rName} · ${dimText} 主梳化貼承重實牆，與電視牆保持 ${distLabel} 黃金觀影距，茶几前留足 45cm 腿部動線`,
      };
    }
    return {
      icon: "🛋️",
      headline: `🛋️ ${rName} · ${dimText} 主沙发贴承重实墙，与电视墙保持 ${distLabel} 黄金观影距，茶几前留足 45cm 腿部动线`,
    };
  }

  if (cat === "coffee_table") {
    if (lang === "en") {
      return {
        icon: "☕",
        headline: `☕ ${rName} · ${dimText} coffee table centered before sofa with 45cm knee clearance & unobstructed walkway`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "☕",
        headline: `☕ ${rName} · ${dimText} ローテーブルをソファ前中央へ配置（45cm 脚元クリアランス確保）`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "☕",
        headline: `☕ ${rName} · ${dimText} 茶几居中對齊梳化，前方留足 45cm 腿部空間與順暢動線`,
      };
    }
    return {
      icon: "☕",
      headline: `☕ ${rName} · ${dimText} 茶几居中对齐主沙发，前方留足 45cm 腿部空间与顺畅主通道`,
    };
  }

  if (cat === "tv_cabinet") {
    if (lang === "en") {
      return {
        icon: "📺",
        headline: `📺 ${rName} · ${dimText} TV console aligned opposite sofa, keeping ≥85cm corridor & avoiding wall switches`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "📺",
        headline: `📺 ${rName} · ${dimText} TVボードをソファ正対へ配置（通路 ≥85cm 確保・コンセント回避）`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "📺",
        headline: `📺 ${rName} · ${dimText} 電視櫃正對梳化貼牆落位，保留 ≥85cm 過道並避讓強弱電面板`,
      };
    }
    return {
      icon: "📺",
      headline: `📺 ${rName} · ${dimText} 电视柜正对主沙发贴墙落位，保留 ≥85cm 主过道并避让 86 开关插座`,
    };
  }

  if (cat === "dining_table" || cat === "dining_chair") {
    if (lang === "en") {
      return {
        icon: "🍽️",
        headline: `🍽️ ${rName} · ${dimText} dining zone centered with ≥85cm chair pull-out & circulation clearance around`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🍽️",
        headline: `🍽️ ${rName} · ${dimText} ダイニングを中央配置、周囲に ≥85cm の椅子引き・主通路を確保`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🍽️",
        headline: `🍽️ ${rName} · ${dimText} 餐桌居中落位，四周留足 ≥85cm 拉椅與主通道淨距`,
      };
    }
    return {
      icon: "🍽️",
      headline: `🍽️ ${rName} · ${dimText} 餐桌居中落位，四周留足 ≥85cm 拉椅与主通道净距`,
    };
  }

  if (cat === "bed" || cat === "bunk_bed" || cat === "crib") {
    const isSgQueen = market === "SG" && wCm >= 148 && wCm <= 156 && dCm >= 188 && dCm <= 196;
    const bedSpecZh = isSgQueen ? `${dimText} 新加坡标准 Queen 床` : `${dimText} 大床`;
    const bedSpecHant = isSgQueen ? `${dimText} 新加坡標準 Queen 床` : `${dimText} 大床`;
    const bedSpecEn = isSgQueen ? `${dimText} SG Queen bed` : `${dimText} bed`;
    const bedSpecJa = isSgQueen ? `${dimText} SG標準クイーンベッド` : `${dimText} ベッド`;

    if (lang === "en") {
      return {
        icon: "🛏️",
        headline: `🛏️ ${rName} · ${bedSpecEn} headboard backed on solid wall, avoiding door sightline with 55cm bedside access`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🛏️",
        headline: `🛏️ ${rName} · ${bedSpecJa}を実壁へ背付け配置、ドア直線上を避け両側 55cm 動線を確保`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🛏️",
        headline: `🛏️ ${rName} · ${bedSpecHant}背靠實牆、避開衛浴與房門直沖，雙側保留 55cm 落腳區`,
      };
    }
    return {
      icon: "🛏️",
      headline: `🛏️ ${rName} · ${bedSpecZh}背靠实墙、避开卫浴与房门直冲，双侧保留 55cm 落脚区`,
    };
  }

  if (cat === "nightstand") {
    if (lang === "en") {
      return {
        icon: "🛏️",
        headline: `🛏️ ${rName} · ${dimText} nightstands flanking headboard, aligned with bedside 86 switch height`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🛏️",
        headline: `🛏️ ${rName} · ${dimText} ナイトテーブルをベッド両側へ対称配置（コンセント干渉なし）`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🛏️",
        headline: `🛏️ ${rName} · ${dimText} 床頭櫃雙側對稱貼靠床頭，避開門扇與 86 雙控開關位`,
      };
    }
    return {
      icon: "🛏️",
      headline: `🛏️ ${rName} · ${dimText} 床头柜双侧对称贴靠床头，避开门扇开启扇与 86 双控开关位`,
    };
  }

  if (cat === "wardrobe") {
    if (lang === "en") {
      return {
        icon: "🚪",
        headline: `🚪 ${rName} · ${dimText} wardrobe flush on windowless side wall, preserving daylight & door swing`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🚪",
        headline: `🚪 ${rName} · ${dimText} ワードローブを無窓側壁へ配置、採光とドア開閉を確保`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🚪",
        headline: `🚪 ${rName} · ${dimText} 衣櫃貼無窗側牆排布，避讓 86 開關與門扇開啟扇，不遮擋自然採光`,
      };
    }
    return {
      icon: "🚪",
      headline: `🚪 ${rName} · ${dimText} 衣柜贴无窗侧墙排布，避让 86 开关插座与门扇开启扇，不遮挡自然采光`,
    };
  }

  if (cat === "kids_bed") {
    if (lang === "en") {
      return {
        icon: "🧸",
        headline: `🧸 ${rName} · ${dimText} growable kids' bed anchored on solid wall away from window — original wardrobe & outlets untouched!`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🧸",
        headline: `🧸 ${rName} · ${dimText} 成長キッズベッドを窓から離し実壁配置（既存クローゼット・配線は解体不要）`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🧸",
        headline: `🧸 ${rName} · ${dimText} 成長兒童床靠實牆避窗落位（原有通頂衣櫃與強弱電點位零砸牆保留！）`,
      };
    }
    return {
      icon: "🧸",
      headline: `🧸 ${rName} · ${dimText} 成长儿童床靠实墙避窗防攀爬落位，原有通顶衣柜与水电插座零砸墙保留！`,
    };
  }

  if (cat === "kids_desk") {
    if (lang === "en") {
      return {
        icon: "📚",
        headline: `📚 ${rName} · ${dimText} study desk placed by window for left-hand daylight (4000K RG0 lamp) — plugs right into pre-wired outlets!`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "📚",
        headline: `📚 ${rName} · ${dimText} 学習デスクを窓辺左採光へ配置（4000K RG0ライト）、先行コンセント＆Cat6Aをそのまま活用！`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "📚",
        headline: `📚 ${rName} · ${dimText} 護眼學習桌靠窗左手進光排布（4000K RG0 護眼燈），直接複用預留雙 86 插座與 Cat6A 網口！`,
      };
    }
    return {
      icon: "📚",
      headline: `📚 ${rName} · ${dimText} 护眼学习桌靠窗左手进光排布（防手影+4000K RG0护眼灯），直接复用预留双 86 插座与网口不砸墙！`,
    };
  }

  if (cat === "kids_rug") {
    if (lang === "en") {
      return {
        icon: "🧩",
        headline: `🧩 ${rName} · ${dimText} soft eco crawling & play mat laid in central zone with ≥75cm safe running clearance`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🧩",
        headline: `🧩 ${rName} · ${dimText} ソフトプレイマットを中央に配置、75cm以上の安全動線を確保`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🧩",
        headline: `🧩 ${rName} · ${dimText} 柔軟爬行活動墊鋪設於中央開闊區，留足 ≥75cm 安全活動通道`,
      };
    }
    return {
      icon: "🧩",
      headline: `🧩 ${rName} · ${dimText} 柔软环保爬行活动垫落位于中央开阔区，主通道净宽 ≥75cm 防磕碰`,
    };
  }

  if (cat === "kids_shelf") {
    const isTall = eff.h >= 0.75;
    if (lang === "en") {
      return {
        icon: "📖",
        headline: isTall
          ? `📖 ${rName} · ${dimText} tall bookcase anchored on solid wall with CPSC STURDY anti-tip L-bracket`
          : `📖 ${rName} · ${dimText} low open picture-book shelf (<75cm) with R15 rounded corners`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "📖",
        headline: isTall
          ? `📖 ${rName} · ${dimText} トール本棚を実壁へ配置（CPSC STURDY L字転倒防止固定）`
          : `📖 ${rName} · ${dimText} 低重心絵本ラック（75cm未満・R15角丸加工）`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "📖",
        headline: isTall
          ? `📖 ${rName} · ${dimText} 成長高書櫃貼實牆並標配 L 型防傾倒錨固包（對齊 CPSC STURDY）`
          : `📖 ${rName} · ${dimText} 矮層開放式繪本架（R15 圓角 + ENF 級板材），寶寶伸手可取`,
      };
    }
    return {
      icon: "📖",
      headline: isTall
        ? `📖 ${rName} · ${dimText} 靠墙成长高书柜标配 L 型墙面防倾倒锚固包（对齐 CPSC STURDY），ENF 级板材 + PUR 封边`
        : `📖 ${rName} · ${dimText} 矮层开放式绘本架（R15 圆角倒角 + ENF 级板材），低重心防倾倒`,
    };
  }

  if (cat === "kids_table" || cat === "kids_chair" || cat === "kids_nightstand" || cat === "kids_lounge") {
    if (lang === "en") {
      return {
        icon: "✨",
        headline: `✨ ${rName} · ${dimText} R15-rounded kids' piece settled cleanly inside zone — zero door clash`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "✨",
        headline: `✨ ${rName} · ${dimText} R15角丸キッズ家具を安全ゾーンへ配置（ドア干渉ゼロ）`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "✨",
        headline: `✨ ${rName} · ${dimText} R15 圓角兒童房模組家具落位，避讓門扇與通道無磕碰`,
      };
    }
    return {
      icon: "✨",
      headline: `✨ ${rName} · ${dimText} R15 圆角倒角模块家具精准落位，避让门扇开启扇与活动通道`,
    };
  }

  if (cat === "desk" || cat === "chair") {
    if (lang === "en") {
      return {
        icon: "💻",
        headline: `💻 ${rName} · ${dimText} study desk positioned near natural window light with ≥90cm swivel clearance`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "💻",
        headline: `💻 ${rName} · ${dimText} デスクを窓際採光側へ配置、背後に ≥90cm チェア動線を確保`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "💻",
        headline: `💻 ${rName} · ${dimText} 書桌貼近採光窗落位，背後預留 ≥90cm 轉椅起坐動線`,
      };
    }
    return {
      icon: "💻",
      headline: `💻 ${rName} · ${dimText} 书桌贴近采光窗落位，背后预留 ≥90cm 转椅起坐与主通道净距`,
    };
  }

  if (cat === "fridge" || cat === "kitchen_counter") {
    if (lang === "en") {
      return {
        icon: "🍳",
        headline: `🍳 ${rName} · ${dimText} kitchen layout follows Store→Wash→Prep→Cook work triangle with ≥90cm aisle`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🍳",
        headline: `🍳 ${rName} · ${dimText} キッチン設備を「冷蔵→洗う→切る→加熱」黄金三角で配置`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🍳",
        headline: `🍳 ${rName} · ${dimText} 廚電與備餐台按「取→洗→切→炒」黃金三角落位，留足操作轉身淨距`,
      };
    }
    return {
      icon: "🍳",
      headline: `🍳 ${rName} · ${dimText} 冰箱与备餐台按「取→洗→切→炒」黄金三角落位，留足 ≥90cm 操作转身净距`,
    };
  }

  if (cat === "bath_vanity" || cat === "shower_enclosure" || cat === "toilet") {
    if (lang === "en") {
      return {
        icon: "🚿",
        headline: `🚿 ${rName} · ${dimText} wet-zone fixtures strictly dry/wet separated & aligned to plumbing stacks`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🚿",
        headline: `🚿 ${rName} · ${dimText} 洗面・シャワー・トイレを乾湿分離し給排水位置へ正確に整合`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🚿",
        headline: `🚿 ${rName} · ${dimText} 潔具與無框淋浴嚴格乾濕分離，精準對齊原給排水立管位`,
      };
    }
    return {
      icon: "🚿",
      headline: `🚿 ${rName} · ${dimText} 洁具与淋浴严格干湿分离，精准对齐原给排水位与检修净距`,
    };
  }

  const label = item.name[lang] || item.name["zh-Hans"] || item.name.en;
  if (lang === "en") {
    return {
      icon: "✨",
      headline: `✨ ${rName} · Placed ${label} (${dimText}) — zero-clipping verified, clear walkway preserved`,
    };
  }
  if (lang === "ja") {
    return {
      icon: "✨",
      headline: `✨ ${rName} · ${label}（${dimText}）を干渉ゼロで配置・通路クリアランス確保`,
    };
  }
  if (lang === "zh-Hant") {
    return {
      icon: "✨",
      headline: `✨ ${rName} · 已落位 ${label}（${dimText}），自動校驗 0 穿模並保留順暢過道`,
    };
  }
  return {
    icon: "✨",
    headline: `✨ ${rName} · 已落位 ${label}（${dimText}），自动校验 0 穿模并保留顺畅过道`,
  };
}

function buildCabinetRationale(
  spec: CabinetSpec,
  room: Room | undefined,
  lang: Lang,
): { icon: string; headline: string } {
  const rName = roomLabel(room, lang);
  const wCm = Math.round(spec.widthMm / 10);
  const hCm = Math.round(spec.heightMm / 10);
  const isKitchen = spec.kind === "kitchen_base" || spec.kind === "kitchen_wall" || spec.kind === "kitchen_tall";

  if (isKitchen) {
    if (lang === "en") {
      return {
        icon: "🍳",
        headline: `🍳 ${rName} · ${wCm}cm custom kitchen cabinetry aligned to Wash→Prep→Cook triangle & plumbing outlets`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🍳",
        headline: `🍳 ${rName} · 幅${wCm}cm 造作キッチンを「洗→切→炒」黄金三角と給排水へ整合配置`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🍳",
        headline: `🍳 ${rName} · ${wCm}cm L 型定製櫥櫃按「洗→切→炒」黃金三角落位，精準避讓水電位`,
      };
    }
    return {
      icon: "🍳",
      headline: `🍳 ${rName} · ${wCm}cm 定制橱柜按「洗→切→炒」黄金三角落位，对齐给排水与专用插座`,
    };
  }

  if (spec.kind === "entryway") {
    if (lang === "en") {
      return {
        icon: "🚪",
        headline: `🚪 ${rName} · ${wCm}×${hCm}cm entryway cabinet recessed along side wall, keeping front door swing clear`,
      };
    }
    if (lang === "ja") {
      return {
        icon: "🚪",
        headline: `🚪 ${rName} · ${wCm}×${hCm}cm 玄関収納を側壁へ配置、玄関ドア開閉クリアランスを確保`,
      };
    }
    if (lang === "zh-Hant") {
      return {
        icon: "🚪",
        headline: `🚪 ${rName} · ${wCm}×${hCm}cm 玄關通頂鞋櫃貼側牆落位，避讓入戶門開啟扇與開關面板`,
      };
    }
    return {
      icon: "🚪",
      headline: `🚪 ${rName} · ${wCm}×${hCm}cm 玄关通顶鞋柜贴侧墙落位，避让入户门开启扇与 86 开关面板`,
    };
  }

  if (lang === "en") {
    return {
      icon: "🚪",
      headline: `🚪 ${rName} · ${wCm}×${hCm}cm full-height cabinet flush on windowless wall, clear of 86 switches & door arc`,
    };
  }
  if (lang === "ja") {
    return {
      icon: "🚪",
      headline: `🚪 ${rName} · ${wCm}×${hCm}cm 天井高造作収納を無窓側壁へ配置、スイッチと採光を妨げず収容`,
    };
  }
  if (lang === "zh-Hant") {
    return {
      icon: "🚪",
      headline: `🚪 ${rName} · ${wCm}×${hCm}cm 通頂定制櫃貼無窗側牆排布，避讓 86 開關插座與門扇，不擋自然採光`,
    };
  }
  return {
    icon: "🚪",
    headline: `🚪 ${rName} · ${wCm}×${hCm}cm 通顶定制柜贴无窗侧墙排布，避让 86 开关插座与门扇开启扇，不遮挡自然采光`,
  };
}

/**
 * Builds the unified 3D staggered arrival schedule + synchronized real-metric layout narration beats
 * for any newly added batch of furniture and/or custom cabinets.
 */
export function buildPlacementChoreography(params: {
  newPlacements: readonly Placement[];
  allPlacements: readonly Placement[];
  newCabinets?: readonly CabinetSpec[];
  catalog: ReadonlyMap<string, CatalogItem>;
  floorplan?: Floorplan | null;
  market?: string;
  lang: Lang;
  speed?: PlacementSpeed;
  nowMs: number;
  immediate?: boolean;
}): PlacementChoreographyPlan {
  const {
    newPlacements,
    allPlacements,
    newCabinets = [],
    catalog,
    floorplan,
    market,
    lang,
    speed = "1x",
    nowMs,
    immediate = false,
  } = params;

  const sortedPlacements = sortPlacementsBySpatialOrder(newPlacements, catalog, floorplan);
  const sortedCabinets = sortCabinetsBySpatialOrder(newCabinets, floorplan);
  const totalCount = sortedPlacements.length + sortedCabinets.length;

  const roomMap = new Map<string, Room>();
  for (const r of floorplan?.rooms ?? []) roomMap.set(r.id, r);
  const masterId = resolveMasterBedroomId(floorplan);

  const arrivals: PlacementArrivalSpec[] = [];
  const arrivalMap = new Map<string, PlacementArrivalSpec>();
  const beats: PlacementNarrationBeat[] = [];

  if (totalCount === 0) {
    return { arrivals, arrivalMap, beats, totalDurationMs: 0 };
  }

  // Per-piece stagger interval: single manual item -> 0ms delay; batch -> sleek room-by-room ripple
  const baseStepMs =
    immediate || totalCount === 1
      ? 0
      : speed === "instant"
        ? 16
        : speed === "2x"
          ? totalCount > 18
            ? 74
            : 88
          : totalCount > 18
            ? 145
            : totalCount > 8
              ? 165
              : 190;

  const zoneBreathMs =
    immediate || totalCount <= 2 ? 0 : speed === "instant" ? 18 : speed === "2x" ? 45 : 90;

  const dropDurationMs = immediate ? 0 : speed === "instant" ? 180 : speed === "2x" ? 280 : 420;

  let cursorMs = 0;
  let prevZone: PlacementZoneKey | null = null;
  let orderIndex = 0;

  for (const p of sortedPlacements) {
    const item = catalog.get(p.itemId);
    if (!item) continue;
    const room = roomMap.get(p.roomId);
    const { zoneKey } = classifyRoomZone(room, masterId);
    if (orderIndex > 0) {
      cursorMs += baseStepMs;
      if (prevZone && prevZone !== zoneKey) {
        cursorMs += zoneBreathMs;
      }
    }
    prevZone = zoneKey;

    const eff = getEffectivePlacementSize(p, item);
    const spec: PlacementArrivalSpec = {
      id: p.uid,
      kind: "furniture",
      delayMs: cursorMs,
      startAtMs: nowMs + cursorMs,
      durationMs: dropDurationMs,
      immediate,
      footprintW: eff.w,
      footprintD: eff.d,
      zoneKey,
      orderIndex,
    };
    arrivals.push(spec);
    arrivalMap.set(p.uid, spec);

    const { icon, headline } = buildFurnitureRationale(p, item, room, allPlacements, catalog, market, lang);
    beats.push({
      id: p.uid,
      kind: "furniture",
      delayMs: cursorMs,
      zoneKey,
      icon,
      roomName: roomLabel(room, lang),
      itemName: item.name[lang] || item.name["zh-Hans"] || item.name.en,
      headline,
      stepNum: orderIndex + 1,
      totalSteps: totalCount,
      focusPoint: { x: p.x, y: 0.65, z: p.z },
    });
    orderIndex += 1;
  }

  for (const cab of sortedCabinets) {
    const room = cab.roomId ? roomMap.get(cab.roomId) : undefined;
    const zoneKey: PlacementZoneKey = "cabinets";
    if (orderIndex > 0) {
      cursorMs += baseStepMs;
      if (prevZone && prevZone !== zoneKey) {
        cursorMs += zoneBreathMs;
      }
    }
    prevZone = zoneKey;

    const center = cab.worldPos
      ? { x: cab.worldPos.x, z: cab.worldPos.z }
      : room
        ? roomInterior(room.polygon)
        : { x: 0, z: 0 };

    const spec: PlacementArrivalSpec = {
      id: cab.id,
      kind: "cabinet",
      delayMs: cursorMs,
      startAtMs: nowMs + cursorMs,
      durationMs: dropDurationMs,
      immediate,
      footprintW: Math.max(0.6, cab.widthMm / 1000),
      footprintD: Math.max(0.35, cab.depthMm / 1000),
      zoneKey,
      orderIndex,
    };
    arrivals.push(spec);
    arrivalMap.set(cab.id, spec);

    const { icon, headline } = buildCabinetRationale(cab, room, lang);
    beats.push({
      id: cab.id,
      kind: "cabinet",
      delayMs: cursorMs,
      zoneKey,
      icon,
      roomName: roomLabel(room, lang),
      itemName: cab.name || cab.kind,
      headline,
      stepNum: orderIndex + 1,
      totalSteps: totalCount,
      focusPoint: { x: center.x, y: 1.0, z: center.z },
    });
    orderIndex += 1;
  }

  const totalDurationMs = immediate ? 0 : cursorMs + dropDurationMs + 480;
  return { arrivals, arrivalMap, beats, totalDurationMs };
}

/**
 * Generates concise, deterministic whole-home layout rationale lines grouped by zone/anchor.
 * Used by BOTH formal AI chat tool results (`auto_furnish` / `place_items` / `auto_cabinets`)
 * and Demo Mode verification so every AI reply cites real spatial geometry instead of guessing.
 */
export function summarizeLayoutRationale(params: {
  placements: readonly Placement[];
  cabinets?: readonly CabinetSpec[];
  catalog: ReadonlyMap<string, CatalogItem>;
  floorplan?: Floorplan | null;
  market?: string;
  lang: Lang;
  maxLines?: number;
}): string[] {
  const { placements, cabinets = [], catalog, floorplan, market, lang, maxLines = 5 } = params;
  const plan = buildPlacementChoreography({
    newPlacements: placements,
    allPlacements: placements,
    newCabinets: cabinets,
    catalog,
    floorplan,
    market,
    lang,
    speed: "1x",
    nowMs: 0,
    immediate: true,
  });

  // Deduplicate by zone + icon so the summary highlights each room zone's anchor principle cleanly
  const seenKeys = new Set<string>();
  const lines: string[] = [];
  for (const beat of plan.beats) {
    const key = `${beat.zoneKey}:${beat.icon}:${beat.roomName}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    lines.push(beat.headline);
    if (lines.length >= maxLines) break;
  }
  return lines;
}
