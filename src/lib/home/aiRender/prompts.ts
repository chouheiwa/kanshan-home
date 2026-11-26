// Stage 10: Deterministic architectural prompt & style-parameter builder pulling real materials,
// finishes, cabinets, lighting, and furniture from Design + Floorplan.
import { findItem } from "../catalog";
import { MARKETS, findMarket } from "../markets";
import type { Design, Floorplan, I18n, Room } from "../types";
import {
  AI_RENDER_STYLES,
  type AiRenderStyle,
  type AiRenderStylePreset,
  type ArchitecturalPromptBundle,
  type VirtualStagingMaterialItem,
  type VirtualStagingMaterialSummary,
} from "./types";

export const AI_RENDER_STYLE_PRESETS: Record<AiRenderStyle, AiRenderStylePreset> = {
  cream_wood: {
    id: "cream_wood",
    label: {
      en: "Cream Wood",
      "zh-Hans": "奶油原木",
      "zh-Hant": "奶油原木",
      ja: "クリームウッド",
    },
    blurb: {
      en: "Soft ivory plaster, honey oak flooring, curved warm upholstery",
      "zh-Hans": "温柔奶白艺术漆、浅蜜橡木地板、柔光漫反射",
      "zh-Hant": "溫柔奶白藝術漆、淺蜜橡木地板、柔光漫反射",
      ja: "アイボリー漆喰とハニーオーク床、柔らかな間接照明",
    },
    swatch: ["#F7F1E5", "#D8B88C", "#8C6D4F"],
    colorTempK: 3400,
    promptKeywords: [
      "warm creamy off-white limewash walls",
      "matte natural honey oak hardwood planks",
      "soft curved boucle and linen upholstery",
      "gentle morning daylight through sheer curtains",
    ],
    lightingCue: "soft diffused 3400K cove light blended with warm sheer-filtered daylight",
    materialCue: "warm matte cream micro-cement, natural oak grain, brushed champagne brass",
    grade: {
      rgbGain: [1.05, 1.01, 0.93],
      rgbLift: [8, 5, -2],
      contrast: 1.07,
      saturation: 0.94,
      bloomStrength: 0.24,
      vignette: 0.14,
      ambientTintHex: "#F7E7CE",
      ambientTintAlpha: 0.11,
    },
  },
  modern_minimal: {
    id: "modern_minimal",
    label: {
      en: "Modern Minimal",
      "zh-Hans": "现代极简",
      "zh-Hant": "現代極簡",
      ja: "モダンミニマル",
    },
    blurb: {
      en: "Crisp architectural white, shadow-gap reveals, matte stone & linear light",
      "zh-Hans": "极简建筑白、无主灯线性磁吸光影、高级灰哑光砖",
      "zh-Hant": "極簡建築白、無主燈線性磁吸光影、高級灰啞光磚",
      ja: "シャープな白壁、リニア照明、マットグレー大判タイル",
    },
    swatch: ["#F5F7FA", "#94A3B8", "#1E293B"],
    colorTempK: 4200,
    promptKeywords: [
      "crisp architectural matte white walls with shadow-gap baseboards",
      "large-format light grey porcelain floor tiles with razor-thin grout",
      "recessed magnetic track linear lighting and clean geometric silhouettes",
      "balanced high-dynamic-range daylight",
    ],
    lightingCue: "crisp 4200K recessed magnetic linear lights with clean architectural daylight",
    materialCue: "matte white lacquer, anodized charcoal aluminum, honed grey porcelain",
    grade: {
      rgbGain: [0.98, 1.01, 1.05],
      rgbLift: [2, 3, 6],
      contrast: 1.14,
      saturation: 0.88,
      bloomStrength: 0.18,
      vignette: 0.16,
      ambientTintHex: "#DCE8F7",
      ambientTintAlpha: 0.08,
    },
  },
  light_french: {
    id: "light_french",
    label: {
      en: "Light French",
      "zh-Hans": "轻法式奶油",
      "zh-Hant": "輕法式奶油",
      ja: "ライトフレンチ",
    },
    blurb: {
      en: "Delicate PU wall moldings, herringbone oak, warm champagne accents",
      "zh-Hans": "精致石膏线雕花、人字拼橡木地板、香槟金细节",
      "zh-Hant": "精緻石膏線雕花、人字拼橡木地板、香檳金細節",
      ja: "モールディング装飾壁、ヘリンボーン床、シャンパンゴールド",
    },
    swatch: ["#FAF6F0", "#DFC6A8", "#9B7E5C"],
    colorTempK: 3300,
    promptKeywords: [
      "delicate Parisian wall panel moldings in warm eggshell white",
      "natural herringbone oak parquet flooring",
      "champagne gold hardware and soft linen drapery",
      "airy sunlit European apartment atmosphere",
    ],
    lightingCue: "airy Parisian afternoon sunlight with warm 3300K alabaster sconces",
    materialCue: "eggshell wall moldings, herringbone oak parquet, honed Calacatta marble",
    grade: {
      rgbGain: [1.06, 1.02, 0.95],
      rgbLift: [9, 6, 1],
      contrast: 1.09,
      saturation: 0.96,
      bloomStrength: 0.26,
      vignette: 0.15,
      ambientTintHex: "#FBEAD8",
      ambientTintAlpha: 0.1,
    },
  },
  japandi: {
    id: "japandi",
    label: {
      en: "Japandi Wabi",
      "zh-Hans": "日式侘寂原木",
      "zh-Hant": "日式侘寂原木",
      ja: "ジャパンディ",
    },
    blurb: {
      en: "Natural ash wood slats, textured limewash, serene low-profile calm",
      "zh-Hans": "浅木格栅、肌理微水泥、低饱和自然禅意光线",
      "zh-Hant": "淺木格柵、肌理微水泥、低飽和自然禪意光線",
      ja: "タモ材ルーバー、珪藻土の質感、静謐な自然光",
    },
    swatch: ["#EAE4D7", "#C6B08E", "#6F6250"],
    colorTempK: 3600,
    promptKeywords: [
      "serene Japandi wabi-sabi textured beige limewash walls",
      "vertical natural white oak and ash wood slat accents",
      "woven tatami-inspired linen rug and minimalist low-profile timber furniture",
      "soft overcast zen courtyard daylight",
    ],
    lightingCue: "tranquil overcast north daylight with subtle 3500K paper-lantern warmth",
    materialCue: "hand-troweled sand micro-cement, natural ash timber, raw undyed linen",
    grade: {
      rgbGain: [1.03, 1.0, 0.91],
      rgbLift: [4, 3, -3],
      contrast: 1.06,
      saturation: 0.82,
      bloomStrength: 0.16,
      vignette: 0.18,
      ambientTintHex: "#E8DEC8",
      ambientTintAlpha: 0.12,
    },
  },
  warm_evening: {
    id: "warm_evening",
    label: {
      en: "Warm Evening",
      "zh-Hans": "暖夜氛围灯",
      "zh-Hant": "暖夜氛圍燈",
      ja: "ナイトウォーム",
    },
    blurb: {
      en: "2700K golden cove glow, dramatic wall grazing, cozy dusk luxury",
      "zh-Hans": "2700K 暖金洗墙灯带、深邃暮色蓝窗景、高级氛围感",
      "zh-Hant": "2700K 暖金洗牆燈帶、深邃暮色藍窗景、高級氛圍感",
      ja: "2700Kの間接照明と深いトワイライト、上質な夜の空間",
    },
    swatch: ["#273449", "#D99B52", "#FDE2B8"],
    colorTempK: 2700,
    promptKeywords: [
      "cozy evening architectural interior photography during blue hour",
      "glowing 2700K concealed ceiling cove LED strips and warm wall-washer downlights",
      "rich golden shadows with twilight blue ambiance through windows",
      "editorial luxury hospitality lighting mood",
    ],
    lightingCue: "2700K golden concealed ceiling coves, table lamp pools, deep twilight contrast",
    materialCue: "warm walnut veneer, satin bronze accents, soft glowing plaster highlights",
    grade: {
      rgbGain: [1.14, 0.98, 0.78],
      rgbLift: [-8, -10, -14],
      contrast: 1.22,
      saturation: 1.12,
      bloomStrength: 0.34,
      vignette: 0.28,
      ambientTintHex: "#F59E0B",
      ambientTintAlpha: 0.13,
    },
  },
  luxury_stone: {
    id: "luxury_stone",
    label: {
      en: "Luxury Stone",
      "zh-Hans": "轻奢意式岩板",
      "zh-Hant": "輕奢意式岩板",
      ja: "ラグジュアリーストーン",
    },
    blurb: {
      en: "Bookmatched marble slabs, smoked oak veneer, gallery spotlighting",
      "zh-Hans": "意式连纹大理石岩板、烟熏橡木护墙、美术馆级重点射灯",
      "zh-Hant": "意式連紋大理石岩板、煙燻橡木護牆、美術館級重點射燈",
      ja: "ブックマッチ大理石、スモークオーク、ギャラリースポット照明",
    },
    swatch: ["#E2E4E8", "#646C79", "#23272F"],
    colorTempK: 3500,
    promptKeywords: [
      "Italian quiet-luxury interior with bookmatched honed travertine and marble slabs",
      "smoked walnut wood paneling and blackened steel architectural framing",
      "museum-grade anti-glare accent spotlights creating refined specular highlights",
      "high-craft editorial architectural photography",
    ],
    lightingCue: "3500K museum-grade focused spot accents with crisp shadow sculpting",
    materialCue: "bookmatched grey-veined sintered stone, smoked oak veneer, brushed gunmetal",
    grade: {
      rgbGain: [1.0, 0.99, 1.02],
      rgbLift: [-6, -6, -4],
      contrast: 1.2,
      saturation: 0.86,
      bloomStrength: 0.2,
      vignette: 0.24,
      ambientTintHex: "#CBD5E1",
      ambientTintAlpha: 0.08,
    },
  },
};

export function isAiRenderStyle(value: unknown): value is AiRenderStyle {
  return typeof value === "string" && (AI_RENDER_STYLES as readonly string[]).includes(value);
}

export function getStylePreset(style: AiRenderStyle): AiRenderStylePreset {
  return AI_RENDER_STYLE_PRESETS[style] ?? AI_RENDER_STYLE_PRESETS.cream_wood;
}

const ROOM_KIND_EN: Record<Room["kind"], string> = {
  living: "living and dining room",
  dining: "dining room",
  bedroom: "bedroom",
  washitsu: "Japanese tatami washitsu room",
  study: "home study and library",
  kitchen: "kitchen",
  bathroom: "bathroom",
  laundry: "laundry and utility room",
  genkan: "Japanese genkan entrance foyer",
  basement: "basement media and recreation room",
  garage: "private residential garage",
  stairwell: "architectural stairwell",
  void: "double-height atrium living hall",
  balcony: "enclosed sun balcony",
  terrace: "outdoor rooftop terrace",
  courtyard: "private landscaped courtyard garden",
  other: "multipurpose study room",
};

const NEGATIVE_PROMPT_BASE =
  "distorted geometry, shifted walls, extra doors, missing windows, bent furniture, floating objects, blurry textures, cartoonish 3d clay, text watermark, fisheye lens distortion, cluttered mess";

function roomDimsFromPolygon(room: Room | undefined): { width: number; depth: number; areaM2: number } {
  if (!room || !room.polygon.length) return { width: 4.2, depth: 3.6, areaM2: 15.1 };
  const xs = room.polygon.map((p) => p.x);
  const zs = room.polygon.map((p) => p.z);
  const width = Math.round((Math.max(...xs) - Math.min(...xs)) * 10) / 10;
  const depth = Math.round((Math.max(...zs) - Math.min(...zs)) * 10) / 10;
  return {
    width: Math.max(1.2, width),
    depth: Math.max(1.2, depth),
    areaM2: Math.round(room.area * 10) / 10,
  };
}

/**
 * Deterministically build an architectural prompt grounded in the actual Floorplan room geometry,
 * finishes, tiling, ceiling/feature wall, cabinets, lighting mood, and placed furniture.
 */
export function buildArchitecturalPrompt(
  design: Design,
  fp: Floorplan,
  opts: {
    roomId?: string;
    style: AiRenderStyle;
    promptOverride?: string;
    hasMask?: boolean;
  },
): ArchitecturalPromptBundle {
  const preset = getStylePreset(opts.style);
  const room =
    (opts.roomId ? fp.rooms.find((r) => r.id === opts.roomId) : undefined) ??
    fp.rooms.find((r) => r.kind === "living") ??
    fp.rooms[0];

  const dims = roomDimsFromPolygon(room);
  const roomNameEn = room ? room.name.en : "living room";
  const materialsUsed: string[] = [];

  // 1. Finishes
  if (design.finishes) {
    materialsUsed.push(`wall color ${design.finishes.wallColor} (${design.finishes.wallpaper} texture)`);
    materialsUsed.push(`${design.finishes.floor} flooring`);
  }

  // 2. Room Tiling override
  const roomTiling = room ? design.tiling?.rooms?.[room.id] : undefined;
  if (roomTiling) {
    materialsUsed.push(
      `${roomTiling.material} ${roomTiling.tileW}x${roomTiling.tileH}mm floor tiles in ${roomTiling.pattern} pattern (${roomTiling.color})`,
    );
  }

  // 3. Ceiling & feature walls
  const roomCeiling = room ? design.ceilingWall?.rooms?.[room.id] : undefined;
  if (roomCeiling && roomCeiling.style !== "flat") {
    materialsUsed.push(`${roomCeiling.style} ceiling (drop ${roomCeiling.dropMm}mm)`);
  }
  const roomFeatures = room
    ? (design.ceilingWall?.featureWalls ?? []).filter((fw) => fw.roomId === room.id)
    : [];
  for (const fw of roomFeatures.slice(0, 2)) {
    materialsUsed.push(`${fw.style} feature wall (${fw.accentColor})`);
  }

  // 4. Custom cabinets in room
  const roomCabinets = room
    ? (design.cabinets?.items ?? []).filter((c) => c.roomId === room.id)
    : [];
  for (const cab of roomCabinets.slice(0, 3)) {
    materialsUsed.push(`custom ${cab.kind} cabinet (${cab.doorStyle}, ${cab.doorColor})`);
  }

  // 5. Furniture placements in room
  const roomPlacements = room
    ? design.placements.filter((p) => p.roomId === room.id)
    : design.placements;
  const furnitureNames: string[] = [];
  for (const p of roomPlacements.slice(0, 8)) {
    const item = findItem(p.itemId);
    if (item) {
      furnitureNames.push(`${item.name.en} (${item.material})`);
    }
  }

  // 6. Lighting mood
  const lightingMood = design.lighting?.mood;
  const lightingSegment = lightingMood
    ? `room lighting mood set to ${lightingMood}, ${preset.lightingCue}`
    : preset.lightingCue;

  const geometryConstraint = opts.hasMask
    ? "LOCAL MASK INPAINTING: strictly modify ONLY the brushed mask area while keeping all unmasked walls, ceiling, floor, and surrounding furniture 100% unchanged."
    : "GEOMETRY-CONSTRAINED RENDER: strictly preserve every architectural wall edge, room corner, window opening, doorway position, camera focal length, and furniture silhouette from the 3D structural guide.";

  const customPart = opts.promptOverride?.trim()
    ? `User specific direction: ${opts.promptOverride.trim()}.`
    : "";

  const segments = [
    `Photorealistic architectural interior photograph of a ${dims.width}m x ${dims.depth}m (${dims.areaM2}m²) ${roomNameEn}.`,
    geometryConstraint,
    `Style direction: ${preset.label.en} — ${preset.promptKeywords.join(", ")}.`,
    materialsUsed.length
      ? `Actual design materials to respect: ${materialsUsed.join("; ")}.`
      : `Signature surfaces: ${preset.materialCue}.`,
    furnitureNames.length
      ? `Placed furniture to preserve faithfully: ${furnitureNames.join(", ")}.`
      : "",
    `Lighting & atmosphere: ${lightingSegment}.`,
    customPart,
    "Shot on 24mm tilt-shift architectural lens, f/8, natural global illumination, crisp vertical lines, magazine editorial realism.",
  ].filter(Boolean);

  return {
    prompt: segments.join(" "),
    negativePrompt: NEGATIVE_PROMPT_BASE,
    roomId: room?.id,
    roomNameEn,
    roomDimsM: dims,
    materialsUsed,
    furnitureCount: roomPlacements.length,
    stylePreset: preset,
  };
}

/**
 * Build deterministic raw-room Virtual Staging prompt for renovating an empty/bare concrete room photo.
 */
export function buildVirtualStagingPrompt(opts: {
  roomKind: Room["kind"];
  style: AiRenderStyle;
  roomAreaM2?: number;
  customPrompt?: string;
}): { prompt: string; negativePrompt: string; stylePreset: AiRenderStylePreset } {
  const preset = getStylePreset(opts.style);
  const roomDesc = ROOM_KIND_EN[opts.roomKind] ?? "living room";
  const areaText = opts.roomAreaM2 ? `approx. ${Math.round(opts.roomAreaM2)}m² ` : "";
  const custom = opts.customPrompt?.trim() ? `Owner request: ${opts.customPrompt.trim()}.` : "";

  const prompt = [
    `Virtual interior staging & full renovation of this bare/empty ${areaText}${roomDesc} photograph.`,
    "STRICT STRUCTURAL LOCK: preserve exact concrete walls, structural beams, window frames, exterior view, ceiling slab height, and camera perspective from the uploaded photo.",
    `Transform raw concrete/bare surfaces into finished ${preset.label.en} architecture: ${preset.promptKeywords.join(", ")}.`,
    `Materials: ${preset.materialCue}.`,
    `Stage with proportional modern ${roomDesc} furniture, curated decor, and ${preset.lightingCue}.`,
    custom,
    "Ultra-realistic interior renovation before/after photography, natural shadows anchored to floor, crisp perspective.",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    prompt,
    negativePrompt: `${NEGATIVE_PROMPT_BASE}, bare concrete floor, unfinished wires, construction debris`,
    stylePreset: preset,
  };
}

const DEFAULT_AREA_BY_KIND: Record<Room["kind"], number> = {
  living: 26,
  dining: 16,
  bedroom: 14,
  washitsu: 10,
  study: 12,
  kitchen: 8,
  bathroom: 6,
  laundry: 5,
  genkan: 5,
  basement: 24,
  garage: 22,
  stairwell: 6,
  void: 18,
  balcony: 7,
  terrace: 14,
  courtyard: 22,
  other: 11,
};

const STYLE_COST_MULT: Record<AiRenderStyle, number> = {
  cream_wood: 1.05,
  modern_minimal: 1.0,
  light_french: 1.15,
  japandi: 1.08,
  warm_evening: 1.12,
  luxury_stone: 1.32,
};

const MATERIAL_SPEC_BY_STYLE: Record<AiRenderStyle, { wall: I18n; floor: I18n; lighting: I18n; soft: I18n }> = {
  cream_wood: {
    wall: { en: "Cream matte limewash & curved corners", "zh-Hans": "奶油柔光艺术漆 + 弧形阴角", "zh-Hant": "奶油柔光藝術漆 + 弧形陰角", ja: "クリーム調漆喰・Rコーナー仕上げ" },
    floor: { en: "Natural honey oak engineered planks", "zh-Hans": "浅蜜橡木三层实木复合地板", "zh-Hant": "淺蜜橡木三層實木複合地板", ja: "ハニーオーク複合フローリング" },
    lighting: { en: "3400K recessed ceiling cove + anti-glare spots", "zh-Hans": "3400K 吊顶灯带 + 深杯防眩射灯", "zh-Hant": "3400K 吊頂燈帶 + 深杯防眩射燈", ja: "3400K間接照明・グレアレスダウンライト" },
    soft: { en: "Curved boucle sofa / linen drapery set", "zh-Hans": "奶油羊羔绒软装 + 透光白纱窗帘", "zh-Hant": "奶油羊羔絨軟裝 + 透光白紗窗簾", ja: "ブークレ生地家具・リネンレースカーテン" },
  },
  modern_minimal: {
    wall: { en: "Architectural matte white + shadow-gap trim", "zh-Hans": "哑光建筑白乳胶漆 + 极窄暗装踢脚线", "zh-Hant": "啞光建築白乳膠漆 + 極窄暗裝踢腳線", ja: "マットホワイト塗装・極細見切り" },
    floor: { en: "750×1500mm matte light-grey porcelain tiles", "zh-Hans": "750×1500mm 浅灰柔光通铺岩板砖", "zh-Hant": "750×1500mm 淺灰柔光通鋪岩板磚", ja: "750×1500mm大判マットグレー磁器タイル" },
    lighting: { en: "4200K recessed magnetic linear track", "zh-Hans": "4200K 预埋磁吸轨道无主灯系统", "zh-Hant": "4200K 預埋磁吸軌道無主燈系統", ja: "4200K埋込マグネットトラック照明" },
    soft: { en: "Low-profile modular furniture & matte drapery", "zh-Hans": "模块几何感家具 + 高密纯色遮光帘", "zh-Hant": "模塊幾何感傢俬 + 高密純色遮光簾", ja: "モジュラー家具・シンプル遮光カーテン" },
  },
  light_french: {
    wall: { en: "Eggshell paint + delicate PU wall moldings", "zh-Hans": "蛋壳光乳胶漆 + 轻法式 PU 石膏线框", "zh-Hant": "蛋殼光乳膠漆 + 輕法式 PU 石膏線框", ja: "エッグシェル塗装・PUモールディング" },
    floor: { en: "Herringbone natural oak parquet", "zh-Hans": "人字拼天然橡木实木地板", "zh-Hant": "人字拼天然橡木實木地板", ja: "天然オークヘリンボーン床" },
    lighting: { en: "3300K alabaster pendant & warm wall sconces", "zh-Hans": "3300K 云石吊灯 + 法式氛围壁灯", "zh-Hant": "3300K 雲石吊燈 + 法式氛圍壁燈", ja: "3300Kアラバスター照明・ブラケット" },
    soft: { en: "Warm velvet accents & champagne hardware", "zh-Hans": "轻法式天鹅绒单椅 + 香槟金五金", "zh-Hant": "輕法式天鵝絨單椅 + 香檳金五金", ja: "ベルベットチェア・シャンパン金具" },
  },
  japandi: {
    wall: { en: "Textured sand micro-cement & oak slats", "zh-Hans": "暖沙肌理微水泥 + 局部原木格栅", "zh-Hant": "暖沙肌理微水泥 + 局部原木格柵", ja: "サンド調左官仕上げ・タモ材ルーバー" },
    floor: { en: "Brushed matte white oak wide planks", "zh-Hans": "拉丝哑光白橡宽板地板", "zh-Hant": "拉絲啞光白橡寬板地板", ja: "幅広ホワイトオーク無垢フローリング" },
    lighting: { en: "3500K concealed perimeter wash & rice-paper glow", "zh-Hans": "3500K 见光不见灯洗墙槽 + 柔光吊灯", "zh-Hant": "3500K 見光不見燈洗牆槽 + 柔光吊燈", ja: "3500K建築化照明・和紙調ペンダント" },
    soft: { en: "Low timber frame furniture & woven linen rug", "zh-Hans": "低矮原木框架家具 + 剑麻亚麻地毯", "zh-Hant": "低矮原木框架傢俬 + 劍麻亞麻地氈", ja: "ロースタイル木製家具・リネンラグ" },
  },
  warm_evening: {
    wall: { en: "Warm greige plaster & walnut wall paneling", "zh-Hans": "暖咖微水泥 + 黑胡桃木饰面护墙", "zh-Hant": "暖咖微水泥 + 黑胡桃木飾面護牆", ja: "ウォームグレージュ左官・ウォールナット突板" },
    floor: { en: "Smoked walnut wide-plank timber", "zh-Hans": "烟熏胡桃木宽板实木复合地板", "zh-Hant": "煙燻胡桃木寬板實木複合地板", ja: "スモークウォールナット幅広床" },
    lighting: { en: "2700K golden grazing strips + dimmable spots", "zh-Hans": "2700K 暖金洗墙灯带 + 智能调光射灯", "zh-Hant": "2700K 暖金洗牆燈帶 + 智能調光射燈", ja: "2700K調光間接照明・ウォールウォッシャー" },
    soft: { en: "Full-grain leather & moody wool textiles", "zh-Hans": "头层焦糖皮沙发 + 羊毛质感软装", "zh-Hant": "頭層焦糖皮梳化 + 羊毛質感軟裝", ja: "本革ソファ・ウールファブリック" },
  },
  luxury_stone: {
    wall: { en: "Bookmatched sintered stone slab + smoked veneer", "zh-Hans": "意式连纹岩板背景墙 + 烟熏木饰面", "zh-Hant": "意式連紋岩板背景牆 + 煙燻木飾面", ja: "大判セラミック石材・スモーク突板" },
    floor: { en: "900×1800mm honed travertine-look porcelain", "zh-Hans": "900×1800mm 意式莱姆石质感大板砖", "zh-Hant": "900×1800mm 意式萊姆石質感大板磚", ja: "900×1800mmトラバーチン調大判タイル" },
    lighting: { en: "3500K museum-grade narrow-beam spotlights", "zh-Hans": "3500K 美术馆级窄角防眩重点射灯", "zh-Hant": "3500K 美術館級窄角防眩重點射燈", ja: "3500K美術館グレード狭角スポット照明" },
    soft: { en: "Italian designer furniture & brushed gunmetal", "zh-Hans": "意式极简真皮软装 + 枪灰拉丝金属", "zh-Hant": "意式極簡真皮軟裝 + 槍灰拉絲金屬", ja: "イタリアンモダン家具・ガンメタル金物" },
  },
};

/**
 * Deterministic matched material & budget range summary for Raw-Room Virtual Staging.
 */
export function buildVirtualStagingSummary(opts: {
  roomKind: Room["kind"];
  style: AiRenderStyle;
  roomAreaM2?: number;
  marketCode?: string;
}): VirtualStagingMaterialSummary {
  const areaM2 = Math.max(4, Math.min(120, Math.round((opts.roomAreaM2 ?? DEFAULT_AREA_BY_KIND[opts.roomKind] ?? 18) * 10) / 10));
  const mult = STYLE_COST_MULT[opts.style] ?? 1;
  const market = findMarket(opts.marketCode ?? "SG") ?? MARKETS[0];
  const perCny = market.perCny;
  const specs = MATERIAL_SPEC_BY_STYLE[opts.style] ?? MATERIAL_SPEC_BY_STYLE.cream_wood;

  const wallCny = Math.round(areaM2 * 320 * mult);
  const floorCny = Math.round(areaM2 * 380 * mult);
  const lightingCny = Math.round((1800 + areaM2 * 140) * mult);
  const softCny = Math.round((opts.roomKind === "bathroom" ? 2600 : opts.roomKind === "kitchen" ? 4200 : 4800 + areaM2 * 320) * mult);

  const materials: VirtualStagingMaterialItem[] = [
    {
      category: { en: "Wall & Ceiling Finish", "zh-Hans": "墙顶饰面", "zh-Hant": "牆頂飾面", ja: "壁・天井仕上げ" },
      spec: specs.wall,
      estCny: wallCny,
      estLocal: Math.round(wallCny * perCny),
    },
    {
      category: { en: "Flooring Material", "zh-Hans": "地面主材", "zh-Hant": "地面主材", ja: "床材" },
      spec: specs.floor,
      estCny: floorCny,
      estLocal: Math.round(floorCny * perCny),
    },
    {
      category: { en: "Lighting System", "zh-Hans": "灯光系统", "zh-Hant": "燈光系統", ja: "照明計画" },
      spec: specs.lighting,
      estCny: lightingCny,
      estLocal: Math.round(lightingCny * perCny),
    },
    {
      category: { en: "Staged Furniture & Soft Decor", "zh-Hans": "配套家具软装", "zh-Hant": "配套傢俬軟裝", ja: "家具・ソフトデコ" },
      spec: specs.soft,
      estCny: softCny,
      estLocal: Math.round(softCny * perCny),
    },
  ];

  const baseSum = materials.reduce((s, m) => s + m.estCny, 0);
  const estimatedLowCny = Math.round(baseSum * 0.88);
  const estimatedHighCny = Math.round(baseSum * 1.18);

  return {
    roomKind: opts.roomKind,
    style: opts.style,
    areaM2,
    currency: market.currency,
    estimatedLowCny,
    estimatedHighCny,
    estimatedLowLocal: Math.round(estimatedLowCny * perCny),
    estimatedHighLocal: Math.round(estimatedHighCny * perCny),
    materials,
  };
}
