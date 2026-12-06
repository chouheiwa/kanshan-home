// Item #169: Pure-TS Interactive Free-Grid Custom Cabinet Engine, 4 Door Crafts,
// 3 Handleless + Classic Handle Crafts & Foshan Factory Cutlist BOM Synchronization.
import { tr } from "./electric/labels";
import type { I18n } from "./types";
import type { CabinetBom, CabinetSpec, DoorStyle } from "./cabinet/types";

export const HANDLE_CRAFTS = [
  "bevel_45",
  "push_open",
  "gola_profile",
  "classic_handle",
] as const;
export type HandleCraft = (typeof HANDLE_CRAFTS)[number];

export const FEATURED_DOOR_CRAFTS = [
  "flat",
  "shaker",
  "louver",
  "fluted_glass",
] as const;
export type FeaturedDoorCraft = (typeof FEATURED_DOOR_CRAFTS)[number];

export const GRID_CELL_CONTENTS = [
  "empty",
  "shelf",
  "drawers",
  "hanging_long",
  "hanging_short",
  "trouser_rack",
] as const;
export type GridCellContent = (typeof GRID_CELL_CONTENTS)[number];

export type CabinetGridLeaf = {
  id: string;
  kind: "leaf";
  content: GridCellContent;
  /** Number of drawers when content === "drawers" (2 or 3). */
  drawerCount?: 2 | 3;
  /** Recessed 3000K top-edge motion-sensor LED strip inside this cell. */
  ledStrip?: boolean;
};

export type CabinetGridBranch = {
  id: string;
  kind: "branch";
  /** "horizontal" adds horizontal shelf dividers (stacks children top-to-bottom); "vertical" adds vertical divider panels (left-to-right). */
  split: "horizontal" | "vertical";
  ratios: number[];
  children: CabinetGridNode[];
};

export type CabinetGridNode = CabinetGridLeaf | CabinetGridBranch;

export const DOOR_CRAFT_META: Record<
  FeaturedDoorCraft,
  {
    id: FeaturedDoorCraft;
    label: I18n;
    shortLabel: I18n;
    blurb: I18n;
    surchargeNote: I18n;
  }
> = {
  flat: {
    id: "flat",
    label: tr("Minimalist Flat PET Matte", "极简平板 PET 肤感门", "極簡平板 PET 膚感門", "ミニマルフラットPET扉"),
    shortLabel: tr("Flat PET", "极简平板门", "極簡平板門", "平板PET"),
    blurb: tr("Anti-fingerprint skin-touch flush door", "零造型极简肤感平板，易打理耐刮", "零造型極簡膚感平板，易打理耐刮", "指紋防止マットのフラット扉"),
    surchargeNote: tr("Base price", "基础工艺价", "基礎工藝價", "標準価格"),
  },
  shaker: {
    id: "shaker",
    label: tr("French / Shaker Milled Frame", "法式 / 美式铣型凹凸框门", "法式 / 美式銑型凹凸框門", "フレンチ・框組みシェーカー扉"),
    shortLabel: tr("Shaker Frame", "法式铣型门", "法式銑型門", "框組み扉"),
    blurb: tr("3D raised stile & rail perimeter moulding", "真实立体凹凸线框造型，法式/轻复古首选", "真實立體凹凸線框造型，法式/輕復古首選", "立体額縁フレーム加工・クラシック演出"),
    surchargeNote: tr("+¥240/sheet", "+¥240/张门板", "+¥240/張門板", "+¥240/枚"),
  },
  louver: {
    id: "louver",
    label: tr("Breathable Louver Slats", "百叶透气门板", "百葉透氣門板", "通気ルーバー扉"),
    shortLabel: tr("Louver Door", "百叶透气门", "百葉透氣門", "百葉扉"),
    blurb: tr("Ventilated horizontal slats for shoe & laundry cabinets", "横向透气百叶条板，鞋柜/家政柜防潮去味", "橫向透氣百葉條板，鞋櫃/家政櫃防潮去味", "通気性抜群・シューズや家事収納に最適"),
    surchargeNote: tr("+¥280/sheet", "+¥280/张门板", "+¥280/張門板", "+¥280/枚"),
  },
  fluted_glass: {
    id: "fluted_glass",
    label: tr("Fluted Glass & Slim Alu Frame", "长虹玻璃极窄铝框门", "長虹玻璃極窄鋁框門", "モールガラス極細アルミ枠扉"),
    shortLabel: tr("Fluted Glass", "长虹玻璃门", "長虹玻璃門", "長虹ガラス"),
    blurb: tr("Translucent ribbed glass + slim black/champagne aluminum frame revealing interior LEDs", "竖向波纹磨砂玻璃 + 极窄铝框，透出柜内感应灯带与层板光影", "豎向波紋磨砂玻璃 + 極窄鋁框，透出櫃內感應燈帶與層板光影", "縦リブガラス＋極細アルミ枠、庫内LEDが透ける高級仕様"),
    surchargeNote: tr("+¥520/㎡ alu glass", "+¥520/㎡ 铝框玻璃", "+¥520/㎡ 鋁框玻璃", "+¥520/㎡ ガラス枠"),
  },
};

export const HANDLE_CRAFT_META: Record<
  HandleCraft,
  {
    id: HandleCraft;
    label: I18n;
    shortLabel: I18n;
    blurb: I18n;
    costHint: I18n;
  }
> = {
  bevel_45: {
    id: "bevel_45",
    label: tr("45° Bevel Handleless", "门板 45° 斜切免拉手", "門板 45° 斜切免拉手", "45°斜めカット手掛け"),
    shortLabel: tr("45° Bevel", "45°斜切免拉手", "45°斜切免拉手", "45°斜め切欠"),
    blurb: tr("CNC 45° chamfered edge pull — sleek zero-hardware shadow line", "门板内侧 CNC 45° 斜切指槽，简约顺手免五金", "門板內側 CNC 45° 斜切指槽，簡約順手免五金", "扉端部を45°カットしたミニマル手掛け"),
    costHint: tr("+¥35/leaf CNC", "+¥35/扇 CNC斜切", "+¥35/扇 CNC斜切", "+¥35/枚 CNC"),
  },
  push_open: {
    id: "push_open",
    label: tr("Push-to-Open Rebounder", "反弹器按压无拉手", "反彈器按壓無拉手", "プッシュオープン"),
    shortLabel: tr("Push-Open", "反弹器无拉手", "反彈器無拉手", "プッシュ式"),
    blurb: tr("Zero exterior hardware, ultra-flush minimal elevation", "零外露五金，按压弹开、立面极致平整", "零外露五金，按壓彈開、立面極致平整", "金物露出ゼロ・押して開くフラット面"),
    costHint: tr("+¥28–65/pc", "+¥28–65/只反弹器", "+¥28–65/隻反彈器", "+¥28–65/個"),
  },
  gola_profile: {
    id: "gola_profile",
    label: tr("Gola Recessed Metal Profile", "Gola 嵌入式金属隐形拉手", "Gola 嵌入式金屬隱形拉手", "Gola埋込アルミプロファイル"),
    shortLabel: tr("Gola Profile", "Gola隐形拉手", "Gola隱形拉手", "Gola型材"),
    blurb: tr("Continuous recessed champagne/matte-black aluminum C/J channel", "嵌入式金属拉手型材凹槽，兼顾免拉手高级感与开合手感", "嵌入式金屬拉手型材凹槽，兼顧免拉手高級感與開合手感", "埋込金属チャンネルで高級感と操作性を両立"),
    costHint: tr("+¥118/m profile", "+¥118/米 铝型材", "+¥118/米 鋁型材", "+¥118/m 型材"),
  },
  classic_handle: {
    id: "classic_handle",
    label: tr("Classic Minimalist Pull", "常规明装极简拉手", "常規明裝極簡拉手", "スタンダード取っ手"),
    shortLabel: tr("Classic Pull", "明装极简拉手", "明裝極簡拉手", "標準取っ手"),
    blurb: tr("Slim matte-black or brushed metal pull bar", "常规明装哑黑/拉丝极简长拉手，老人小孩好抓握", "常規明裝啞黑/拉絲極簡長拉手，老人小孩好抓握", "握りやすいミニマルバーハンドル"),
    costHint: tr("Standard hardware", "常规拉手五金", "常規拉手五金", "標準金物"),
  },
};

export const GRID_CELL_CONTENT_LABEL: Record<GridCellContent, I18n> = {
  empty: tr("Open / Folded Space", "叠放 / 留空", "疊放 / 留空", "自由収納"),
  shelf: tr("Folded Shelf Space", "叠放隔层", "疊放隔層", "畳み収納"),
  drawers: tr("Drawer Stack", "抽屉组", "抽屜組", "引出しユニット"),
  hanging_long: tr("Long Hanging Rod", "长衣挂杆", "長衣掛桿", "ロングハンガー"),
  hanging_short: tr("Short Hanging Rod", "短衣挂杆", "短衣掛桿", "ショートハンガー"),
  trouser_rack: tr("Pull-Out Trouser Rack", "抽拉裤架", "抽拉褲架", "スライドパンツラック"),
};

/** Resolve effective handle craft (respects legacy `handleless_tall` door style gracefully). */
export function resolveHandleCraft(spec: Pick<CabinetSpec, "doorStyle" | "handleCraft">): HandleCraft {
  if (spec.handleCraft && HANDLE_CRAFTS.includes(spec.handleCraft)) {
    return spec.handleCraft;
  }
  if (spec.doorStyle === "handleless_tall") return "gola_profile";
  return "classic_handle";
}

/** Resolve normalized featured door craft for 3D geometry & UI selection. */
export function resolveDoorCraftVisual(doorStyle: DoorStyle): FeaturedDoorCraft | "sliding" | "open" {
  if (doorStyle === "sliding") return "sliding";
  if (doorStyle === "open") return "open";
  if (doorStyle === "shaker") return "shaker";
  if (doorStyle === "louver") return "louver";
  if (doorStyle === "fluted_glass" || doorStyle === "glass_alu") return "fluted_glass";
  return "flat";
}

let uidCounter = 1;
function nextCellId(prefix = "gc"): string {
  uidCounter = (uidCounter + 1) % 100000;
  return `${prefix}-${uidCounter}-${Math.random().toString(36).slice(2, 5)}`;
}

/** Build an initial interactive free-grid tree directly from a cabinet's existing zones. */
export function initCabinetGrid(spec: CabinetSpec): CabinetGridNode {
  const zones = spec.zones?.length
    ? spec.zones
    : [{ id: "z1", kind: "shelves" as const, widthRatio: 1, shelves: 3 }];

  const buildZoneColumn = (z: CabinetSpec["zones"][number], zi: number): CabinetGridNode => {
    const cid = `bay${zi + 1}`;
    if (z.kind === "hanging_long") {
      return {
        id: `${cid}-col`,
        kind: "branch",
        split: "horizontal",
        ratios: [0.22, 0.78],
        children: [
          { id: `${cid}-top`, kind: "leaf", content: "shelf", ledStrip: Boolean(spec.interiorLed) },
          { id: `${cid}-hang`, kind: "leaf", content: "hanging_long", ledStrip: Boolean(spec.interiorLed) },
        ],
      };
    }
    if (z.kind === "hanging_double") {
      return {
        id: `${cid}-col`,
        kind: "branch",
        split: "horizontal",
        ratios: [0.18, 0.41, 0.41],
        children: [
          { id: `${cid}-top`, kind: "leaf", content: "shelf" },
          { id: `${cid}-h1`, kind: "leaf", content: "hanging_short", ledStrip: Boolean(spec.interiorLed) },
          { id: `${cid}-h2`, kind: "leaf", content: "hanging_short" },
        ],
      };
    }
    if (z.kind === "drawers" || (z.drawers && z.drawers > 0)) {
      const drCnt: 2 | 3 = (z.drawers ?? 3) <= 2 ? 2 : 3;
      if (spec.heightMm < 1100) {
        return { id: `${cid}-dr`, kind: "leaf", content: "drawers", drawerCount: drCnt };
      }
      return {
        id: `${cid}-col`,
        kind: "branch",
        split: "horizontal",
        ratios: [0.22, 0.36, 0.42],
        children: [
          { id: `${cid}-top`, kind: "leaf", content: "shelf" },
          { id: `${cid}-mid`, kind: "leaf", content: "shelf", ledStrip: Boolean(spec.interiorLed) },
          { id: `${cid}-dr`, kind: "leaf", content: "drawers", drawerCount: drCnt },
        ],
      };
    }
    const shelfRows = Math.max(2, Math.min(4, (z.shelves ?? 2) + 1));
    return {
      id: `${cid}-col`,
      kind: "branch",
      split: "horizontal",
      ratios: Array.from({ length: shelfRows }, () => 1 / shelfRows),
      children: Array.from({ length: shelfRows }, (_, ri) => ({
        id: `${cid}-r${ri + 1}`,
        kind: "leaf" as const,
        content: "shelf" as const,
        ...(ri === 1 && spec.interiorLed ? { ledStrip: true } : {}),
      })),
    };
  };

  if (zones.length === 1) {
    return buildZoneColumn(zones[0], 0);
  }
  const totalRatio = zones.reduce((s, z) => s + Math.max(0.2, z.widthRatio), 0);
  return {
    id: "root",
    kind: "branch",
    split: "vertical",
    ratios: zones.map((z) => Math.round((Math.max(0.2, z.widthRatio) / totalRatio) * 1000) / 1000),
    children: zones.map((z, zi) => buildZoneColumn(z, zi)),
  };
}

/** Collect all leaf cells in visual reading order. */
export function listGridLeafCells(node: CabinetGridNode): CabinetGridLeaf[] {
  if (node.kind === "leaf") return [node];
  return node.children.flatMap(listGridLeafCells);
}

function mapGridNode(
  node: CabinetGridNode,
  targetId: string,
  fn: (leaf: CabinetGridLeaf) => CabinetGridNode,
): CabinetGridNode {
  if (node.kind === "leaf") {
    return node.id === targetId ? fn(node) : node;
  }
  return {
    ...node,
    children: node.children.map((ch) => mapGridNode(ch, targetId, fn)),
  };
}

/** Split a cell horizontally (adds a horizontal shelf panel dividing top & bottom halves). */
export function splitGridCellHorizontal(root: CabinetGridNode, cellId: string): CabinetGridNode {
  return mapGridNode(root, cellId, (leaf) => ({
    id: nextCellId("br-h"),
    kind: "branch",
    split: "horizontal",
    ratios: [0.5, 0.5],
    children: [
      { id: `${leaf.id}-t`, kind: "leaf", content: leaf.content === "drawers" ? "shelf" : leaf.content, ledStrip: leaf.ledStrip },
      { id: `${leaf.id}-b`, kind: "leaf", content: leaf.content === "drawers" ? "drawers" : "shelf", drawerCount: leaf.drawerCount },
    ],
  }));
}

/** Split a cell vertically (adds a vertical divider board dividing left & right columns). */
export function splitGridCellVertical(root: CabinetGridNode, cellId: string): CabinetGridNode {
  return mapGridNode(root, cellId, (leaf) => ({
    id: nextCellId("br-v"),
    kind: "branch",
    split: "vertical",
    ratios: [0.5, 0.5],
    children: [
      { id: `${leaf.id}-l`, kind: "leaf", content: leaf.content, drawerCount: leaf.drawerCount, ledStrip: leaf.ledStrip },
      { id: `${leaf.id}-r`, kind: "leaf", content: "shelf" },
    ],
  }));
}

/** Change the interior functional content of a single grid cell (drawers, hanging rod, trouser rack, shelf, empty). */
export function setGridCellContent(
  root: CabinetGridNode,
  cellId: string,
  content: GridCellContent,
  opts?: { drawerCount?: 2 | 3 },
): CabinetGridNode {
  return mapGridNode(root, cellId, (leaf) => ({
    ...leaf,
    content,
    ...(content === "drawers" ? { drawerCount: opts?.drawerCount ?? leaf.drawerCount ?? 3 } : { drawerCount: undefined }),
  }));
}

/** Toggle an embedded 3000K top-edge motion-sensor LED strip inside a single cell. */
export function toggleGridCellLed(root: CabinetGridNode, cellId: string, force?: boolean): CabinetGridNode {
  return mapGridNode(root, cellId, (leaf) => ({
    ...leaf,
    ledStrip: force !== undefined ? force : !leaf.ledStrip,
  }));
}

/** Merge a cell with its adjacent sibling (collapsing its parent branch if only 2 children remain). */
export function mergeGridCell(root: CabinetGridNode, cellId: string): CabinetGridNode {
  if (root.kind === "leaf") return root;
  const idx = root.children.findIndex((c) => c.id === cellId);
  if (idx >= 0) {
    if (root.children.length <= 2) {
      const target = root.children[idx];
      const baseLeaf: CabinetGridLeaf =
        target.kind === "leaf"
          ? { ...target }
          : { id: root.id, kind: "leaf", content: "shelf" };
      return { ...baseLeaf, id: root.id };
    }
    const partnerIdx = idx > 0 ? idx - 1 : idx + 1;
    const mergedRatio = (root.ratios[idx] ?? 0.5) + (root.ratios[partnerIdx] ?? 0.5);
    const keepIdx = Math.min(idx, partnerIdx);
    const dropIdx = Math.max(idx, partnerIdx);
    const nextChildren = root.children.filter((_, i) => i !== dropIdx);
    const nextRatios = root.ratios
      .map((r, i) => (i === keepIdx ? Math.round(mergedRatio * 1000) / 1000 : r))
      .filter((_, i) => i !== dropIdx);
    return { ...root, ratios: nextRatios, children: nextChildren };
  }
  return {
    ...root,
    children: root.children.map((ch) => mergeGridCell(ch, cellId)),
  };
}

/** Physical millimeter layout result for a custom grid tree inside inner cabinet bounds [0..innerW] × [0..innerH] (y=0 at bottom, y=innerH at top). */
export type LaidOutGridCell = {
  id: string;
  xMm: number; // left edge relative to inner left [0..innerW]
  yMm: number; // bottom edge relative to inner bottom [0..innerH]
  wMm: number;
  hMm: number;
  content: GridCellContent;
  drawerCount?: 2 | 3;
  ledStrip?: boolean;
};

export type LaidOutGridBoard = {
  kind: "shelf" | "divider";
  xMm: number; // center X relative to inner left [0..innerW]
  yMm: number; // center Y relative to inner bottom [0..innerH]
  wMm: number; // width along X (for shelf) or thickness T (for divider)
  hMm: number; // thickness T (for shelf) or height along Y (for divider)
};

export type CabinetGridLayout = {
  cells: LaidOutGridCell[];
  shelves: LaidOutGridBoard[];
  dividers: LaidOutGridBoard[];
  totalDrawers: number;
  totalRods: number;
  totalTrouserRacks: number;
  ledCellCount: number;
  ledTotalMeters: number;
};

export function layoutCabinetGrid(
  root: CabinetGridNode,
  innerW: number,
  innerH: number,
  boardT = 18,
): CabinetGridLayout {
  const cells: LaidOutGridCell[] = [];
  const shelves: LaidOutGridBoard[] = [];
  const dividers: LaidOutGridBoard[] = [];

  const walk = (node: CabinetGridNode, x0: number, y0: number, w: number, h: number) => {
    if (node.kind === "leaf" || !node.children.length) {
      const leaf: CabinetGridLeaf =
        node.kind === "leaf" ? node : { id: node.id, kind: "leaf", content: "empty" };
      cells.push({
        id: leaf.id,
        xMm: Math.round(x0),
        yMm: Math.round(y0),
        wMm: Math.max(80, Math.round(w)),
        hMm: Math.max(80, Math.round(h)),
        content: leaf.content,
        drawerCount: leaf.drawerCount,
        ledStrip: leaf.ledStrip,
      });
      return;
    }

    const n = node.children.length;
    const rawRatios = node.children.map((_, i) => Math.max(0.1, node.ratios[i] ?? 1 / n));
    const ratioSum = rawRatios.reduce((s, v) => s + v, 0);

    if (node.split === "vertical") {
      // Children laid out left-to-right with (n - 1) vertical divider boards
      const usableW = Math.max(80 * n, w - (n - 1) * boardT);
      let cursorX = x0;
      for (let i = 0; i < n; i++) {
        const cw = (usableW * rawRatios[i]) / ratioSum;
        walk(node.children[i], cursorX, y0, cw, h);
        if (i < n - 1) {
          dividers.push({
            kind: "divider",
            xMm: Math.round(cursorX + cw + boardT / 2),
            yMm: Math.round(y0 + h / 2),
            wMm: boardT,
            hMm: Math.max(80, Math.round(h)),
          });
        }
        cursorX += cw + boardT;
      }
    } else {
      // Children laid out top-to-bottom (child 0 at top!) with (n - 1) horizontal shelf boards
      const usableH = Math.max(80 * n, h - (n - 1) * boardT);
      let cursorTopY = y0 + h;
      for (let i = 0; i < n; i++) {
        const ch = (usableH * rawRatios[i]) / ratioSum;
        const childBottomY = cursorTopY - ch;
        walk(node.children[i], x0, childBottomY, w, ch);
        if (i < n - 1) {
          shelves.push({
            kind: "shelf",
            xMm: Math.round(x0 + w / 2),
            yMm: Math.round(childBottomY - boardT / 2),
            wMm: Math.max(80, Math.round(w)),
            hMm: boardT,
          });
        }
        cursorTopY = childBottomY - boardT;
      }
    }
  };

  walk(root, 0, 0, innerW, innerH);

  let totalDrawers = 0;
  let totalRods = 0;
  let totalTrouserRacks = 0;
  let ledCellCount = 0;
  let ledTotalMm = 0;

  for (const c of cells) {
    if (c.content === "drawers") totalDrawers += c.drawerCount ?? 3;
    if (c.content === "hanging_long" || c.content === "hanging_short") totalRods += 1;
    if (c.content === "trouser_rack") totalTrouserRacks += 1;
    if (c.ledStrip) {
      ledCellCount += 1;
      ledTotalMm += Math.max(180, c.wMm - 24);
    }
  }

  return {
    cells,
    shelves,
    dividers,
    totalDrawers,
    totalRods,
    totalTrouserRacks,
    ledCellCount,
    ledTotalMeters: Math.round((ledTotalMm / 1000) * 100) / 100,
  };
}

/** Deep sanitizer for persisted CabinetGridNode (bounded depth & child count for API safety). */
export function sanitizeCabinetGrid(raw: unknown, depth = 0): CabinetGridNode | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || depth > 6) return undefined;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(o.id) ? o.id : `gc-${depth}`;
  if (o.kind === "branch" && Array.isArray(o.children)) {
    const split = o.split === "vertical" ? "vertical" : "horizontal";
    const children = o.children
      .slice(0, 6)
      .map((ch) => sanitizeCabinetGrid(ch, depth + 1))
      .filter((ch): ch is CabinetGridNode => ch !== undefined);
    if (!children.length) return undefined;
    if (children.length === 1) return children[0];
    const rawRatios = Array.isArray(o.ratios) ? o.ratios : [];
    const ratios = children.map((_, i) => {
      const v = rawRatios[i];
      return typeof v === "number" && Number.isFinite(v) && v > 0.05 && v < 10 ? Math.round(v * 1000) / 1000 : 1 / children.length;
    });
    return { id, kind: "branch", split, ratios, children };
  }
  const content: GridCellContent = GRID_CELL_CONTENTS.includes(o.content as GridCellContent)
    ? (o.content as GridCellContent)
    : "shelf";
  const drawerCount =
    content === "drawers" ? (o.drawerCount === 2 ? 2 : 3) : undefined;
  const ledStrip = typeof o.ledStrip === "boolean" ? o.ledStrip : undefined;
  return {
    id,
    kind: "leaf",
    content,
    ...(drawerCount !== undefined ? { drawerCount } : {}),
    ...(ledStrip !== undefined ? { ledStrip } : {}),
  };
}

/** Summarize Foshan BOM craft highlights for the live CabinetStudio bar. */
export type CabinetCraftBomSummary = {
  projectionAreaM2: number;
  expandedAreaM2: number;
  totalSheets: number;
  factoryDirectCny: number;
  drawersQty: number;
  trouserRacksQty: number;
  pushOpenersQty: number;
  golaMeters: number;
  ledMeters: number;
  ledDriversQty: number;
  aluGlassM2: number;
  craftDeltaCny: number;
};

export function summarizeCabinetCraftBom(bom: CabinetBom): CabinetCraftBomSummary {
  const hw = (k: string) => bom.hardwareSummary.find((h) => h.kind === k);
  const drawersQty = hw("drawer_slide_pair")?.qty ?? 0;
  const trouserRacksQty = hw("trouser_rack")?.qty ?? 0;
  const pushOpenersQty = hw("push_opener")?.qty ?? 0;
  const golaMeters = hw("gola_profile_m")?.qty ?? 0;
  const ledDriversQty = hw("led_driver")?.qty ?? 0;
  const aluGlassM2 = hw("alu_glass_m2")?.qty ?? 0;

  let ledMeters = 0;
  for (const dec of bom.decompositions) {
    if (dec.spec.customGrid) {
      const innerW = Math.max(200, dec.spec.widthMm - 2 * dec.spec.carcassThicknessMm);
      const kick = dec.spec.kind === "kitchen_wall" || dec.spec.kind === "bath_vanity" ? 0 : dec.spec.toeKickMm;
      const innerH = Math.max(200, dec.spec.heightMm - kick - 2 * dec.spec.carcassThicknessMm);
      ledMeters += layoutCabinetGrid(dec.spec.customGrid, innerW, innerH, dec.spec.carcassThicknessMm).ledTotalMeters;
    } else if (dec.spec.interiorLed) {
      ledMeters += Math.max(0.5, (dec.spec.widthMm - 40) / 1000);
    }
  }
  ledMeters = Math.round(ledMeters * 100) / 100;

  const craftDeltaCny = Math.round(
    (hw("trouser_rack")?.totalCny ?? 0) +
      (hw("push_opener")?.totalCny ?? 0) +
      (hw("gola_profile_m")?.totalCny ?? 0) +
      (hw("sensor_led_strip")?.totalCny ?? 0) +
      (hw("led_driver")?.totalCny ?? 0) +
      (hw("alu_glass_m2")?.totalCny ?? 0),
  );

  return {
    projectionAreaM2: bom.cost.projectionAreaM2,
    expandedAreaM2: bom.cost.expandedAreaM2,
    totalSheets: bom.totalSheets,
    factoryDirectCny: Math.round(bom.cost.factoryDirectCny),
    drawersQty,
    trouserRacksQty,
    pushOpenersQty,
    golaMeters,
    ledMeters,
    ledDriversQty,
    aluGlassM2,
    craftDeltaCny,
  };
}
