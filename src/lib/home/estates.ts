// 楼盘（BTO / 公寓项目）：选楼盘就能带出户型、目的地、项目名（拼柜分组）和大致拿钥匙日期。
// 这里是类型、内置示例楼盘和纯函数（前后端都能用）。真实楼盘存在数据库里（estateStore.ts），
// 用 scripts/import-estate.ts 按 HDB / 开发商公开的户型图录入。
// 示例楼盘名是「示例项目」，不对应任何真实项目；户型用内置的示意户型。
import type { I18n, ImportedFloorplan } from "./types";

/** floorplanId：内置示意户型的 id，或导入户型的 id（此时 importedFloorplan 带着完整户型） */
export type EstateLayout = { floorplanId: string; flatType: I18n; units: number; importedFloorplan?: ImportedFloorplan };
export type Estate = {
  id: string;
  market: string;
  kind: "BTO" | "condo";
  name: I18n;
  town: I18n;
  keys: string; // 预计拿钥匙日期 YYYY-MM-DD
  layouts: EstateLayout[];
  sample?: boolean; // 内置示例楼盘（非真实项目）
  source?: string; // 真实楼盘的数据来源说明（例如「HDB 2027 年 2 月期售楼资料」）
};

const FT = {
  r3: { en: "3-room", "zh-Hans": "三房式", "zh-Hant": "三房式", ja: "3ルーム" },
  r4: { en: "4-room", "zh-Hans": "四房式", "zh-Hant": "四房式", ja: "4ルーム" },
  r5: { en: "5-room", "zh-Hans": "五房式", "zh-Hant": "五房式", ja: "5ルーム" },
  c2: { en: "2-bedroom", "zh-Hans": "两房", "zh-Hant": "兩房", ja: "2寝室" },
  cn78: { en: "78 m² 2BR", "zh-Hans": "78㎡ 两房", "zh-Hant": "78㎡ 兩房", ja: "78㎡ 2LDK" },
  cn89: { en: "89 m² 3BR", "zh-Hans": "89㎡ 刚需三房", "zh-Hant": "89㎡ 剛需三房", ja: "89㎡ 3LDK" },
  cn105: { en: "105 m² 3BR+2B", "zh-Hans": "105㎡ 三房两卫", "zh-Hant": "105㎡ 三房兩廁", ja: "105㎡ 3LDK+2B" },
  cn118: { en: "118 m² 3BR+2B", "zh-Hans": "118㎡ 改善三房", "zh-Hant": "118㎡ 改善三房", ja: "118㎡ 3LDK+2B" },
  cn143: { en: "143 m² 4BR Wide-Hall", "zh-Hans": "143㎡ 四房大横厅", "zh-Hant": "143㎡ 四房大橫廳", ja: "143㎡ ワイドLDK 4LDK" },
  cn168: { en: "168 m² 4BR+3B Grand", "zh-Hans": "168㎡ 双套房大平层", "zh-Hant": "168㎡ 雙套房大平層", ja: "168㎡ グランド4LDK" },
} satisfies Record<string, I18n>;

export const SAMPLE_ESTATES: Estate[] = [
  {
    id: "sg-tengah-a",
    market: "SG",
    kind: "BTO",
    name: { en: "Tengah Sample BTO A", "zh-Hans": "登加 示例 BTO 项目 A", "zh-Hant": "登加 示例 BTO 項目 A", ja: "テンガー サンプル BTO A" },
    town: { en: "Tengah", "zh-Hans": "登加", "zh-Hant": "登加", ja: "テンガー" },
    keys: "2027-06-30",
    layouts: [
      { floorplanId: "sg-hdb-3rm", flatType: FT.r3, units: 220 },
      { floorplanId: "sg-hdb-4rm", flatType: FT.r4, units: 480 },
      { floorplanId: "sg-hdb-5rm", flatType: FT.r5, units: 260 },
    ],
  },
  {
    id: "sg-punggol-b",
    market: "SG",
    kind: "BTO",
    name: { en: "Punggol Sample BTO B", "zh-Hans": "榜鹅 示例 BTO 项目 B", "zh-Hant": "榜鵝 示例 BTO 項目 B", ja: "ポンゴル サンプル BTO B" },
    town: { en: "Punggol", "zh-Hans": "榜鹅", "zh-Hant": "榜鵝", ja: "ポンゴル" },
    keys: "2027-03-31",
    layouts: [
      { floorplanId: "sg-hdb-4rm", flatType: FT.r4, units: 560 },
      { floorplanId: "sg-hdb-5rm", flatType: FT.r5, units: 300 },
    ],
  },
  {
    id: "sg-bayshore-c",
    market: "SG",
    kind: "condo",
    name: { en: "Bayshore Sample Condo C", "zh-Hans": "碧湾 示例公寓项目 C", "zh-Hant": "碧灣 示例公寓項目 C", ja: "ベイショア サンプルコンド C" },
    town: { en: "Bayshore", "zh-Hans": "碧湾", "zh-Hant": "碧灣", ja: "ベイショア" },
    keys: "2027-09-30",
    layouts: [{ floorplanId: "sg-condo-2br", flatType: FT.c2, units: 350 }],
  },
  {
    id: "cn-sz-qianhai",
    market: "CN",
    kind: "condo",
    name: { en: "Shenzhen Nanshan / Qianhai Sample Community", "zh-Hans": "深圳南山 / 前海 改善示例社区", "zh-Hant": "深圳南山 / 前海 改善示例社區", ja: "深セン南山・前海 サンプル物件" },
    town: { en: "Nanshan / Qianhai, Shenzhen", "zh-Hans": "深圳·南山/前海", "zh-Hant": "深圳·南山/前海", ja: "深セン・南山/前海" },
    keys: "2027-05-30",
    layouts: [
      { floorplanId: "est-cn-89-3br", flatType: FT.cn89, units: 320 },
      { floorplanId: "est-cn-118-3br2b", flatType: FT.cn118, units: 260 },
      { floorplanId: "est-cn-143-4br-wide", flatType: FT.cn143, units: 180 },
    ],
  },
  {
    id: "cn-hz-wl",
    market: "CN",
    kind: "condo",
    name: { en: "Hangzhou Future Sci-Tech City Sample Community", "zh-Hans": "杭州未来科技城 示例社区", "zh-Hant": "杭州未來科技城 示例社區", ja: "杭州未来科技城 サンプル物件" },
    town: { en: "Yuhang / Future Sci-Tech City, Hangzhou", "zh-Hans": "杭州·未来科技城", "zh-Hant": "杭州·未來科技城", ja: "杭州・未来科技城" },
    keys: "2027-07-31",
    layouts: [
      { floorplanId: "est-cn-105-3br2b", flatType: FT.cn105, units: 410 },
      { floorplanId: "est-cn-143-4br-wide", flatType: FT.cn143, units: 290 },
      { floorplanId: "est-cn-168-4br3b", flatType: FT.cn168, units: 140 },
    ],
  },
  {
    id: "cn-bj-wangjing",
    market: "CN",
    kind: "condo",
    name: { en: "Beijing Wangjing Sample Community", "zh-Hans": "北京望京 示例社区", "zh-Hant": "北京望京 示例社區", ja: "北京望京 サンプル物件" },
    town: { en: "Chaoyang / Wangjing, Beijing", "zh-Hans": "北京·朝阳望京", "zh-Hant": "北京·朝陽望京", ja: "北京・望京" },
    keys: "2027-04-30",
    layouts: [
      { floorplanId: "est-cn-78-2br", flatType: FT.cn78, units: 280 },
      { floorplanId: "est-cn-105-3br2b", flatType: FT.cn105, units: 360 },
      { floorplanId: "cn-143-4br", flatType: FT.cn143, units: 190 },
    ],
  },
];

for (const e of SAMPLE_ESTATES) e.sample = true;

/** 项目名（拼柜分组用）：楼盘的英文名，保证同楼盘的房屋分到同一组 */
export const estateProject = (e: Estate) => e.name.en;

/** 建议入住日：拿钥匙后约 3 个月（装修期，示意） */
export function suggestedMoveIn(e: Estate): string {
  const t = Date.parse(`${e.keys}T00:00:00Z`) + 90 * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
