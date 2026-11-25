// 冷启动起步方案：三问（谁住 / 风格 / 预算）→ 不调大模型，直接按风格程序摆放。
// 风格定义给界面做色板卡片；摆放程序给接口逐件调用摆放引擎。预算给了就用 fitBudget 压进去。
import type { Finishes, I18n } from "./types";

export type Occupants = "couple" | "family" | "solo";
export type StarterOp = { item: string; room: "living" | "master" | "bed2"; near?: "sofa" | "bed" | "table" | "desk"; facing?: "sofa" };
export type StarterStyle = {
  id: string;
  name: I18n;
  blurb: I18n;
  palette: [string, string, string];
  finishes: Finishes;
  living: StarterOp[];
  master: StarterOp[];
};

const dine = (table: string, chair: string): StarterOp[] => [
  { item: table, room: "living" },
  ...Array.from({ length: 4 }, (): StarterOp => ({ item: chair, room: "living", near: "table" })),
];

export const STARTER_STYLES: StarterStyle[] = [
  {
    id: "japandi",
    name: { en: "Japandi", "zh-Hans": "日系原木", "zh-Hant": "日系原木", ja: "ジャパンディ" },
    blurb: { en: "Light oak, linen, warm white — calm and uncluttered.", "zh-Hans": "浅橡木、亚麻、暖白——安静、不堆砌。", "zh-Hant": "淺橡木、亞麻、暖白——安靜、唔堆砌。", ja: "明るいオーク・リネン・暖かい白。穏やかで無駄のない空間。" },
    palette: ["#d9cbb4", "#c7a77c", "#f6f3ee"],
    finishes: { wallColor: "#f6f3ee", wallpaper: "plain", floor: "oak" },
    living: [
      { item: "SOF-JP-3", room: "living" },
      { item: "RUG-WOOL-2x3", room: "living", near: "sofa" },
      { item: "TBL-COF-OAK", room: "living", near: "sofa" },
      { item: "CAB-TV-OAK", room: "living", facing: "sofa" },
      { item: "LMP-FLR-PAPER", room: "living", near: "sofa" },
      ...dine("TBL-DIN-4", "CHR-DIN-WD"),
    ],
    master: [
      { item: "BED-Q-OAK", room: "master" },
      { item: "NS-OAK", room: "master", near: "bed" },
      { item: "NS-OAK", room: "master", near: "bed" },
      { item: "WDR-2D-OAK", room: "master" },
    ],
  },
  {
    id: "nordic",
    name: { en: "Nordic", "zh-Hans": "北欧", "zh-Hant": "北歐", ja: "北欧" },
    blurb: { en: "Sage green, pale pine, lots of light.", "zh-Hans": "鼠尾草绿、浅松木、充足光线。", "zh-Hant": "鼠尾草綠、淺松木、充足光線。", ja: "セージグリーン・淡いパイン・たっぷりの光。" },
    palette: ["#9aab92", "#e8d9c0", "#f2f4f3"],
    finishes: { wallColor: "#f2f4f3", wallpaper: "plain", floor: "oak" },
    living: [
      { item: "SOF-ND-3", room: "living" },
      { item: "RUG-WOOL-2x3", room: "living", near: "sofa" },
      { item: "TBL-COF-OAK", room: "living", near: "sofa" },
      { item: "CAB-TV-OAK", room: "living", facing: "sofa" },
      { item: "LMP-FLR-LINEN", room: "living", near: "sofa" },
      ...dine("TBL-DIN-4", "CHR-DIN-WD"),
    ],
    master: [
      { item: "BED-Q-PINE", room: "master" },
      { item: "NS-PINE", room: "master", near: "bed" },
      { item: "NS-PINE", room: "master", near: "bed" },
      { item: "WDR-2D-PINE", room: "master" },
    ],
  },
  {
    id: "modern",
    name: { en: "Modern", "zh-Hans": "现代简约", "zh-Hant": "現代簡約", ja: "モダン" },
    blurb: { en: "Grey modular sofa, marble, matte white, clean lines.", "zh-Hans": "灰色模块沙发、大理石、哑光白，线条利落。", "zh-Hant": "灰色模組梳化、雲石、啞白，線條俐落。", ja: "グレーのモジュールソファ・大理石・マットホワイト。直線的で無駄なし。" },
    palette: ["#8d9096", "#e4e2dd", "#eceff1"],
    finishes: { wallColor: "#eef0f2", wallpaper: "plain", floor: "tile" },
    living: [
      { item: "SOF-MD-L", room: "living" },
      { item: "RUG-GRY-16", room: "living", near: "sofa" },
      { item: "TBL-COF-STN", room: "living", near: "sofa" },
      { item: "CAB-TV-WHT", room: "living", facing: "sofa" },
      { item: "LMP-FLR-ARC", room: "living", near: "sofa" },
      ...dine("TBL-DIN-RD", "CHR-DIN-MD"),
    ],
    master: [
      { item: "BED-K-UPH", room: "master" },
      { item: "NS-WHT", room: "master", near: "bed" },
      { item: "NS-WHT", room: "master", near: "bed" },
      { item: "WDR-SL-WHT", room: "master" },
    ],
  },
  {
    id: "industrial",
    name: { en: "Industrial", "zh-Hans": "工业风", "zh-Hant": "工業風", ja: "インダストリアル" },
    blurb: { en: "Cognac leather, black steel, walnut, raw texture.", "zh-Hans": "干邑色真皮、黑钢、胡桃木，质感粗犷。", "zh-Hant": "干邑色真皮、黑鋼、胡桃木，質感粗獷。", ja: "コニャックレザー・黒スチール・ウォールナット。素材感重視。" },
    palette: ["#8a5a3b", "#3d3f44", "#6b4a33"],
    finishes: { wallColor: "#e8e4de", wallpaper: "plain", floor: "walnut" },
    living: [
      { item: "SOF-CL-2", room: "living" },
      { item: "RUG-GRY-16", room: "living", near: "sofa" },
      { item: "TBL-COF-WAL", room: "living", near: "sofa" },
      { item: "CAB-TV-WAL", room: "living", facing: "sofa" },
      { item: "LMP-FLR-ARC", room: "living", near: "sofa" },
      ...dine("TBL-DIN-WAL", "CHR-DIN-WAL"),
    ],
    master: [
      { item: "BED-D-MT", room: "master" },
      { item: "NS-WAL", room: "master", near: "bed" },
      { item: "NS-WAL", room: "master", near: "bed" },
      { item: "WDR-3D-WAL", room: "master" },
    ],
  },
  {
    id: "classic",
    name: { en: "Classic warm", "zh-Hans": "经典暖色", "zh-Hant": "經典暖色", ja: "クラシック" },
    blurb: { en: "Walnut, warm fabrics, a homely, settled feel.", "zh-Hans": "胡桃木、暖色织物，踏实的居家感。", "zh-Hant": "胡桃木、暖色織物，踏實嘅居家感。", ja: "ウォールナット・暖かいファブリック。落ち着いた住まい。" },
    palette: ["#6b4a33", "#c9b8a3", "#f3ece2"],
    finishes: { wallColor: "#f3ece2", wallpaper: "stripe", floor: "walnut" },
    living: [
      { item: "SOF-WAL-3", room: "living" },
      { item: "RUG-WOOL-2x3", room: "living", near: "sofa" },
      { item: "TBL-COF-WAL", room: "living", near: "sofa" },
      { item: "CAB-TV-WAL", room: "living", facing: "sofa" },
      { item: "LMP-FLR-LINEN", room: "living", near: "sofa" },
      ...dine("TBL-DIN-WAL", "CHR-DIN-MD"),
    ],
    master: [
      { item: "BED-Q-WAL", room: "master" },
      { item: "NS-WAL", room: "master", near: "bed" },
      { item: "NS-WAL", room: "master", near: "bed" },
      { item: "WDR-3D-WAL", room: "master" },
    ],
  },
];

/** 按居住结构决定摆哪些房间：两口子 = 客厅 + 主卧；有孩子 = 加儿童房；独居 = 精简客厅（不摆餐桌） */
export function starterOps(style: StarterStyle, occupants: Occupants): StarterOp[] {
  const living = occupants === "solo" ? style.living.filter((op) => op.near !== "table" && !["TBL-DIN-4", "TBL-DIN-RD", "TBL-DIN-WAL"].includes(op.item)) : style.living;
  const ops = [...living, ...style.master];
  if (occupants === "family") {
    ops.push(
      { item: "BED-D-MT", room: "bed2" },
      { item: "DSK-OAK-12", room: "bed2" },
      { item: "CHR-OFF", room: "bed2", near: "desk" },
      { item: "NS-PINE", room: "bed2", near: "bed" },
    );
  }
  return ops;
}

export const findStarterStyle = (id: string) => STARTER_STYLES.find((s) => s.id === id);