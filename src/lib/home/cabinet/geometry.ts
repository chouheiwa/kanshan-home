// Stage 3: Pure-TS deterministic parametric panel decomposition, edge-banding, hardware BOM, and 3D box meshes.
// Clean-room native TypeScript inspired by RajwanYair/WoodworkingShop (MIT).
import { tr } from "../electric/labels";
import type { I18n } from "../types";
import { computeAdvancedCabinetExtras, isFlutedGlassDoor, isHandlelessDoor } from "./advanced"; // Stage 11
import type {
  BoxMesh3D,
  CabinetDecomposition,
  CabinetSpec,
  HardwareItem,
  HardwareKind,
  HardwareTier,
  MaterialGroup,
  PanelPart,
  PanelRole,
} from "./types";

// Industry-standard woodworking joinery & clearance constants (mm)
export const DOOR_GAP_MM = 2;
export const BACK_SETBACK_MM = 18; // rear wall-scribing void behind 9mm back panel
export const BACK_DADO_MM = 10; // groove depth into sides/top/bottom
export const SHELF_SETBACK_MM = 20; // front clearance for door hinges / bumpers
export const DRAWER_SLIDE_CLEARANCE_MM = 13; // per side (26mm total)
export const DRAWER_BOX_THICKNESS_MM = 18;
export const DRAWER_FRONT_GAP_MM = 3;
export const MAX_BACK_SECTION_W_MM = 1180; // splits wide backs so every piece fits a 1220mm sheet

export const HARDWARE_CATALOG: Record<
  HardwareKind,
  { label: I18n; unit: I18n; prices: Record<HardwareTier, number> }
> = {
  hinge_soft_close: {
    label: tr("Soft-close 110° hinge", "缓冲阻尼铰链", "緩衝阻尼門鉸", "ソフトクローズ丁番"),
    unit: tr("pcs", "只", "隻", "個"),
    prices: { domestic_dtc: 14, mid_hettich: 28, premium_blum: 48 },
  },
  drawer_slide_pair: {
    label: tr("Soft-close drawer slide pair", "三节缓冲抽屉滑轨（副）", "三節緩衝抽屜路軌（副）", "ソフトクローズスライドレール（組）"),
    unit: tr("pairs", "副", "副", "組"),
    prices: { domestic_dtc: 68, mid_hettich: 150, premium_blum: 260 },
  },
  hanging_rod: {
    label: tr("Aluminium hanging rod + flanges", "铝合金挂衣杆 + 杆座", "鋁合金掛衣通 + 座", "アルミハンガーパイプ"),
    unit: tr("sets", "根", "支", "本"),
    prices: { domestic_dtc: 45, mid_hettich: 65, premium_blum: 95 },
  },
  shelf_pin: {
    label: tr("5mm steel shelf support pin", "5mm 钢制层板托", "5mm 鋼製層板托", "棚ダボ（スチール）"),
    unit: tr("pcs", "颗", "粒", "個"),
    prices: { domestic_dtc: 1.5, mid_hettich: 2.5, premium_blum: 4 },
  },
  handle: {
    label: tr("Cabinet pull / recessed handle", "极简拉手 / 免拉手反弹器", "極簡拉手 / 免拉手反彈器", "キャビネット取っ手"),
    unit: tr("pcs", "个", "個", "個"),
    prices: { domestic_dtc: 22, mid_hettich: 42, premium_blum: 68 },
  },
  cam_connector: {
    label: tr("3-in-1 cam lock & dowel set", "三合一连接件 + 木榫", "三合一連接件 + 木榫", "カムロック連結金具"),
    unit: tr("sets", "套", "套", "組"),
    prices: { domestic_dtc: 2, mid_hettich: 3.5, premium_blum: 5 },
  },
  sliding_track_set: {
    label: tr("Heavy-duty damped sliding track set", "静音阻尼推拉门轨道套件", "靜音阻尼趟門軌道套件", "ソフトクローズ引き戸レールセット"),
    unit: tr("sets", "套", "套", "式"),
    prices: { domestic_dtc: 280, mid_hettich: 520, premium_blum: 880 },
  },
  anti_tip_bracket: {
    label: tr("Steel L-bracket wall anchor", "防倾倒靠墙角码固定件", "防傾倒靠牆角碼固定件", "転倒防止壁固定金具"),
    unit: tr("pcs", "个", "個", "個"),
    prices: { domestic_dtc: 8, mid_hettich: 12, premium_blum: 16 },
  },
  adjustable_foot: {
    label: tr("Heavy-duty levelling foot", "橱柜可调承重地脚", "櫥櫃可調承重地腳", "アジャスター脚"),
    unit: tr("pcs", "个", "個", "個"),
    prices: { domestic_dtc: 6, mid_hettich: 10, premium_blum: 15 },
  },
  // Stage 11: Advanced non-standard hardware
  door_straightener: {
    label: tr("Tall-door aluminium straightener bar (>2.2m)", "一门到顶铝合金门板拉直器 (>2.2m)", "一門到頂鋁合金門板拉直器 (>2.2m)", "トール扉用アルミ反り止め金具"),
    unit: tr("pcs", "根", "支", "本"),
    prices: { domestic_dtc: 65, mid_hettich: 110, premium_blum: 165 },
  },
  corner_carousel: {
    label: tr("270° L-corner pull-out carousel", "L型转角 270° 飞碟拉篮", "L型轉角 270° 飛碟拉籃", "L字コーナー回転バスケット"),
    unit: tr("sets", "套", "套", "式"),
    prices: { domestic_dtc: 680, mid_hettich: 1280, premium_blum: 2150 },
  },
  corner_hinge_165: {
    label: tr("165° wide-angle corner hinge", "165° 转角大角度缓冲铰链", "165° 轉角大角度緩衝門鉸", "165°広角コーナー丁番"),
    unit: tr("pcs", "只", "隻", "個"),
    prices: { domestic_dtc: 26, mid_hettich: 54, premium_blum: 92 },
  },
  sensor_led_strip: {
    label: tr("Interior motion-sensor LED strip + driver", "柜内手扫/门磁感应 LED 灯带套装", "櫃內手掃/門磁感應 LED 燈帶套裝", "庫内センサーLED照明セット"),
    unit: tr("sets", "套", "套", "式"),
    prices: { domestic_dtc: 135, mid_hettich: 210, premium_blum: 320 },
  },
};

function edgeBandLenMm(
  w: number,
  l: number,
  edges: { top: boolean; bottom: boolean; left: boolean; right: boolean },
): number {
  return (edges.top ? w : 0) + (edges.bottom ? w : 0) + (edges.left ? l : 0) + (edges.right ? l : 0);
}

function hingesPerDoor(doorHeightMm: number): number {
  if (doorHeightMm <= 900) return 2;
  if (doorHeightMm <= 1600) return 3;
  if (doorHeightMm <= 2100) return 4;
  return 5;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Parametrically decompose a single CabinetSpec into exact cuttable panels, edge-banding totals,
 * hardware BOM, and cabinet-local 3D box meshes.
 */
export function decomposeCabinet(spec: CabinetSpec): CabinetDecomposition {
  const W = spec.widthMm;
  const H = spec.heightMm;
  const D = spec.depthMm;
  const T = spec.carcassThicknessMm;
  const BT = spec.backThicknessMm;
  const DT = spec.doorThicknessMm;
  const kick = spec.kind === "kitchen_wall" || spec.kind === "bath_vanity" ? 0 : spec.toeKickMm;

  // Carcass body sits behind hinged/sliding doors (doors overlay front edge by DT)
  const isSliding = spec.doorStyle === "sliding";
  const trackReserve = isSliding ? 70 : 0;
  const carcassDepth = Math.max(200, D - (spec.doorStyle === "open" ? 0 : DT));
  const internalDepth = Math.max(150, carcassDepth - BACK_SETBACK_MM - BT - trackReserve);
  const shelfDepth = Math.max(140, internalDepth - SHELF_SETBACK_MM);
  const innerW = Math.max(200, W - 2 * T);
  const boxBottomY = kick;
  const boxHeight = Math.max(300, H - kick);
  const innerH = Math.max(200, boxHeight - 2 * T);

  const visibleGrainLock = spec.grainDirection !== "none";
  const panels: PanelPart[] = [];
  const meshes: BoxMesh3D[] = [];
  let seq = 1;

  const addPanel = (p: {
    role: PanelRole;
    label: I18n;
    widthMm: number;
    lengthMm: number;
    thicknessMm: number;
    materialGroup: MaterialGroup;
    color: string;
    grainLock: boolean;
    edges: { top: boolean; bottom: boolean; left: boolean; right: boolean };
    edgeThickness: 1 | 2;
    qty?: number;
  }) => {
    const widthMm = Math.max(40, Math.round(p.widthMm));
    const lengthMm = Math.max(40, Math.round(p.lengthMm));
    const qty = Math.max(1, p.qty ?? 1);
    const eb = edgeBandLenMm(widthMm, lengthMm, p.edges);
    panels.push({
      id: `${spec.id}-p${seq++}`,
      cabinetId: spec.id,
      role: p.role,
      label: p.label,
      widthMm,
      lengthMm,
      thicknessMm: p.thicknessMm,
      materialGroup: p.materialGroup,
      material: spec.material,
      color: p.color,
      grainLock: p.grainLock,
      edgeBandEdges: p.edges,
      edgeBandMm: eb,
      edgeBandThicknessMm: p.edgeThickness,
      qty,
      areaM2: (widthMm * lengthMm) / 1e6,
    });
  };

  const addMesh = (m: Omit<BoxMesh3D, "id">) => {
    meshes.push({
      id: `${spec.id}-m${meshes.length + 1}`,
      ...m,
      cx: r3(m.cx),
      cy: r3(m.cy),
      cz: r3(m.cz),
      sx: r3(m.sx),
      sy: r3(m.sy),
      sz: r3(m.sz),
    });
  };

  const toM = (mm: number) => mm / 1000;
  // Carcass center Z so overall cabinet spans [-D/2, +D/2] with door front at +D/2
  const carcassCenterZ = spec.doorStyle === "open" ? 0 : -DT / 2;
  const carcassFrontZ = carcassCenterZ + carcassDepth / 2;
  const carcassBackZ = carcassCenterZ - carcassDepth / 2;

  // 1. Left & Right side panels (full height H for wardrobes/tall/entryway/tv_wall, boxHeight for kitchen_wall/bath_vanity)
  const sideH = spec.kind === "kitchen_wall" || spec.kind === "bath_vanity" ? boxHeight : H;
  addPanel({
    role: "side",
    label: tr("Side panel (L/R)", "左右侧板", "左右側板", "側板（左右）"),
    widthMm: carcassDepth,
    lengthMm: sideH,
    thicknessMm: T,
    materialGroup: "carcass",
    color: spec.carcassColor,
    grainLock: visibleGrainLock,
    edges: { top: true, bottom: true, left: true, right: false },
    edgeThickness: 1,
    qty: 2,
  });
  for (const sign of [-1, 1] as const) {
    addMesh({
      role: "side",
      cx: toM(sign * (W / 2 - T / 2)),
      cy: toM(sideH / 2),
      cz: toM(carcassCenterZ),
      sx: toM(T),
      sy: toM(sideH),
      sz: toM(carcassDepth),
      color: spec.carcassColor,
      materialGroup: "carcass",
    });
  }

  // 2. Bottom panel
  addPanel({
    role: "bottom",
    label: tr("Bottom panel", "底板", "底板", "底板"),
    widthMm: carcassDepth,
    lengthMm: innerW,
    thicknessMm: T,
    materialGroup: "carcass",
    color: spec.carcassColor,
    grainLock: false,
    edges: { top: false, bottom: false, left: true, right: false },
    edgeThickness: 1,
    qty: 1,
  });
  addMesh({
    role: "bottom",
    cx: 0,
    cy: toM(boxBottomY + T / 2),
    cz: toM(carcassCenterZ),
    sx: toM(innerW),
    sy: toM(T),
    sz: toM(carcassDepth),
    color: spec.carcassColor,
    materialGroup: "carcass",
  });

  // 3. Top panel (kitchen_base uses front + rear stretchers under countertop; others use solid top)
  if (spec.kind === "kitchen_base") {
    const stretcherW = 100;
    addPanel({
      role: "top_stretcher",
      label: tr("Top support rail (F/B)", "地柜顶拉条（前/后）", "地櫃頂拉條（前/後）", "上部補強レール（前後）"),
      widthMm: stretcherW,
      lengthMm: innerW,
      thicknessMm: T,
      materialGroup: "carcass",
      color: spec.carcassColor,
      grainLock: false,
      edges: { top: false, bottom: false, left: true, right: true },
      edgeThickness: 1,
      qty: 2,
    });
    for (const zOff of [carcassFrontZ - stretcherW / 2, carcassBackZ + stretcherW / 2]) {
      addMesh({
        role: "top_stretcher",
        cx: 0,
        cy: toM(H - T / 2),
        cz: toM(zOff),
        sx: toM(innerW),
        sy: toM(T),
        sz: toM(stretcherW),
        color: spec.carcassColor,
        materialGroup: "carcass",
      });
    }
  } else {
    addPanel({
      role: "top",
      label: tr("Top panel", "顶板", "頂板", "天板"),
      widthMm: carcassDepth,
      lengthMm: innerW,
      thicknessMm: T,
      materialGroup: "carcass",
      color: spec.carcassColor,
      grainLock: false,
      edges: { top: false, bottom: false, left: true, right: false },
      edgeThickness: 1,
      qty: 1,
    });
    addMesh({
      role: "top",
      cx: 0,
      cy: toM(H - T / 2),
      cz: toM(carcassCenterZ),
      sx: toM(innerW),
      sy: toM(T),
      sz: toM(carcassDepth),
      color: spec.carcassColor,
      materialGroup: "carcass",
    });
  }

  // 4. Toe-kick plinth when kick > 0
  if (kick > 0) {
    addPanel({
      role: "toe_kick",
      label: tr("Toe-kick plinth", "踢脚线挡板", "踢腳線擋板", "蹴込み板"),
      widthMm: kick,
      lengthMm: innerW,
      thicknessMm: T,
      materialGroup: "carcass",
      color: spec.carcassColor,
      grainLock: false,
      edges: { top: true, bottom: true, left: false, right: false },
      edgeThickness: 1,
      qty: 1,
    });
    addMesh({
      role: "toe_kick",
      cx: 0,
      cy: toM(kick / 2),
      cz: toM(carcassFrontZ - 45),
      sx: toM(innerW),
      sy: toM(kick),
      sz: toM(T),
      color: spec.carcassColor,
      materialGroup: "carcass",
    });
  }

  // 5. Back panel (9mm default in dado groove; split into sections <= 1180mm so every section nests cleanly)
  const backTotalW = innerW + 2 * BACK_DADO_MM;
  const backH = innerH + 2 * BACK_DADO_MM;
  const backSections = Math.max(1, Math.ceil(backTotalW / MAX_BACK_SECTION_W_MM));
  const backSecW = Math.round(backTotalW / backSections);
  addPanel({
    role: "back",
    label: tr("Back panel (in dado)", "背板（插槽工艺）", "背板（插槽工藝）", "背板（溝入れ）"),
    widthMm: backSecW,
    lengthMm: backH,
    thicknessMm: BT,
    materialGroup: "back",
    color: spec.carcassColor,
    grainLock: false,
    edges: { top: false, bottom: false, left: false, right: false },
    edgeThickness: 1,
    qty: backSections,
  });
  addMesh({
    role: "back",
    cx: 0,
    cy: toM(boxBottomY + T + innerH / 2),
    cz: toM(carcassBackZ + BACK_SETBACK_MM + BT / 2),
    sx: toM(innerW),
    sy: toM(innerH),
    sz: toM(BT),
    color: spec.carcassColor,
    materialGroup: "back",
  });

  // 6. Internal zones, vertical dividers, shelves, drawers, hanging rods, and doors
  const zones = spec.zones.length ? spec.zones : [{ id: "z1", kind: "shelves" as const, widthRatio: 1, shelves: 3 }];
  const dividerCount = Math.max(0, zones.length - 1);
  const totalRatio = zones.reduce((s, z) => s + Math.max(0.2, z.widthRatio), 0);
  const usableBayW = Math.max(150 * zones.length, innerW - dividerCount * T);

  if (dividerCount > 0) {
    addPanel({
      role: "divider",
      label: tr("Vertical divider", "竖向中立板", "豎向中立板", "縦仕切り板"),
      widthMm: internalDepth,
      lengthMm: innerH,
      thicknessMm: T,
      materialGroup: "carcass",
      color: spec.carcassColor,
      grainLock: visibleGrainLock,
      edges: { top: false, bottom: false, left: true, right: false },
      edgeThickness: 1,
      qty: dividerCount,
    });
  }

  let totalShelves = 0;
  let totalDrawers = 0;
  let totalRods = 0;
  let totalHinges = 0;
  let totalHandles = 0;
  let totalDoorLeaves = 0; // Stage 11
  let maxDoorLeafW = 0; // Stage 11
  let maxDoorH = 0; // Stage 11

  let cursorX = -W / 2 + T; // left inner edge of current zone (mm)
  const internalCenterZ = carcassBackZ + BACK_SETBACK_MM + BT + internalDepth / 2;
  const shelfCenterZ = carcassBackZ + BACK_SETBACK_MM + BT + shelfDepth / 2;

  for (let zi = 0; zi < zones.length; zi++) {
    const zone = zones[zi];
    const bayW = Math.round((usableBayW * Math.max(0.2, zone.widthRatio)) / totalRatio);
    const bayCenterX = cursorX + bayW / 2;

    // Divider to the right of this zone
    if (zi < zones.length - 1) {
      addMesh({
        role: "divider",
        cx: toM(cursorX + bayW + T / 2),
        cy: toM(boxBottomY + T + innerH / 2),
        cz: toM(internalCenterZ),
        sx: toM(T),
        sy: toM(innerH),
        sz: toM(internalDepth),
        color: spec.carcassColor,
        materialGroup: "carcass",
      });
    }

    // Drawers in this zone
    const drawerCount = zone.drawers ?? (zone.kind === "drawers" ? 3 : 0);
    const drawerH =
      spec.kind === "kitchen_base" || spec.kind === "bath_vanity" || spec.kind === "bay_window_desk"
        ? Math.round((innerH - 20) / Math.max(1, drawerCount))
        : 185;
    const drawerZoneH =
      drawerCount > 0
        ? Math.min(
            spec.kind === "bath_vanity" || spec.kind === "bay_window_desk" ? innerH * 0.88 : innerH * 0.55,
            drawerCount * drawerH,
          )
        : 0;
    const effectiveDrawerH = drawerCount > 0 ? Math.max(110, Math.round(drawerZoneH / drawerCount)) : 0;

    if (drawerCount > 0) {
      totalDrawers += drawerCount;
      const boxW = Math.max(140, bayW - 2 * DRAWER_SLIDE_CLEARANCE_MM);
      const boxD = Math.max(180, Math.min(500, internalDepth - 40));
      const sideHDrawer = Math.max(85, effectiveDrawerH - 32);

      // Drawer front (visible door material)
      addPanel({
        role: "drawer_front",
        label: tr(`Drawer front (Bay ${zi + 1})`, `抽屉面板（第 ${zi + 1} 区）`, `抽屜面板（第 ${zi + 1} 區）`, `引出し前板（区画${zi + 1}）`),
        widthMm: bayW - DRAWER_FRONT_GAP_MM,
        lengthMm: effectiveDrawerH - DRAWER_FRONT_GAP_MM,
        thicknessMm: DT,
        materialGroup: "door",
        color: spec.doorColor,
        grainLock: visibleGrainLock,
        edges: { top: true, bottom: true, left: true, right: true },
        edgeThickness: 2,
        qty: drawerCount,
      });

      // Drawer left + right sides
      addPanel({
        role: "drawer_side",
        label: tr(`Drawer sides (Bay ${zi + 1})`, `抽屉侧帮（第 ${zi + 1} 区）`, `抽屜側幫（第 ${zi + 1} 區）`, `引出し側板（区画${zi + 1}）`),
        widthMm: sideHDrawer,
        lengthMm: boxD,
        thicknessMm: DRAWER_BOX_THICKNESS_MM,
        materialGroup: "carcass",
        color: spec.carcassColor,
        grainLock: false,
        edges: { top: true, bottom: false, left: false, right: false },
        edgeThickness: 1,
        qty: drawerCount * 2,
      });

      // Drawer back
      addPanel({
        role: "drawer_back",
        label: tr(`Drawer back (Bay ${zi + 1})`, `抽屉背板（第 ${zi + 1} 区）`, `抽屜背板（第 ${zi + 1} 區）`, `引出し背板（区画${zi + 1}）`),
        widthMm: sideHDrawer,
        lengthMm: Math.max(100, boxW - 2 * DRAWER_BOX_THICKNESS_MM),
        thicknessMm: DRAWER_BOX_THICKNESS_MM,
        materialGroup: "carcass",
        color: spec.carcassColor,
        grainLock: false,
        edges: { top: true, bottom: false, left: false, right: false },
        edgeThickness: 1,
        qty: drawerCount,
      });

      // Drawer bottom (9mm back board)
      addPanel({
        role: "drawer_bottom",
        label: tr(`Drawer bottom (Bay ${zi + 1})`, `抽屉底板（第 ${zi + 1} 区）`, `抽屜底板（第 ${zi + 1} 區）`, `引出し底板（区画${zi + 1}）`),
        widthMm: Math.max(100, boxW - 16),
        lengthMm: Math.max(140, boxD - 16),
        thicknessMm: BT,
        materialGroup: "back",
        color: spec.carcassColor,
        grainLock: false,
        edges: { top: false, bottom: false, left: false, right: false },
        edgeThickness: 1,
        qty: drawerCount,
      });

      // 3D meshes for drawer fronts (visible for kitchen_base, bath_vanity, bay_window_desk, tv_niche, water_bar, or open cabinets)
      const drawerExposed =
        spec.doorStyle === "open" ||
        spec.kind === "kitchen_base" ||
        spec.kind === "bath_vanity" ||
        spec.kind === "bay_window_desk" ||
        zone.kind === "tv_niche" ||
        zone.kind === "water_bar" ||
        zone.kind === "vanity_basin";
      for (let di = 0; di < drawerCount; di++) {
        const dy = boxBottomY + T + effectiveDrawerH * (di + 0.5);
        addMesh({
          role: "drawer_front",
          cx: toM(bayCenterX),
          cy: toM(dy),
          cz: toM(carcassFrontZ - (drawerExposed ? 0 : 28)),
          sx: toM(bayW - DRAWER_FRONT_GAP_MM),
          sy: toM(effectiveDrawerH - DRAWER_FRONT_GAP_MM),
          sz: toM(DT),
          color: spec.doorColor,
          materialGroup: "door",
          anim: { kind: "drawer", slideAxis: "z", slideDist: r3(Math.min(0.36, toM(boxD) * 0.65)) }, // Stage 11
        });
      }
      if (drawerExposed) {
        totalHandles += drawerCount;
      }
    }

    // Shelves in this zone
    const defaultShelves =
      zone.kind === "shoe_rack"
        ? 6
        : zone.kind === "shelves" || zone.kind === "open_display"
        ? Math.max(1, Math.floor(innerH / 420))
        : zone.kind === "hanging_long" || zone.kind === "hanging_double"
        ? 1
        : zone.kind === "tv_niche"
        ? 1
        : 2;
    const shelfCount = zone.shelves ?? defaultShelves;
    if (shelfCount > 0) {
      totalShelves += shelfCount;
      addPanel({
        role: "shelf",
        label: tr(`Shelf (Bay ${zi + 1})`, `活动层板（第 ${zi + 1} 区）`, `活動層板（第 ${zi + 1} 區）`, `棚板（区画${zi + 1}）`),
        widthMm: shelfDepth,
        lengthMm: bayW,
        thicknessMm: T,
        materialGroup: "carcass",
        color: spec.carcassColor,
        grainLock: false,
        edges: { top: false, bottom: false, left: true, right: false },
        edgeThickness: 1,
        qty: shelfCount,
      });

      const startY = boxBottomY + T + drawerZoneH;
      const availH = Math.max(120, innerH - drawerZoneH);
      for (let si = 0; si < shelfCount; si++) {
        let sy: number;
        if (zone.kind === "hanging_long" || zone.kind === "hanging_double") {
          // Top bedding shelf near top
          sy = H - T - 380 - si * 340;
        } else if (zone.kind === "tv_niche") {
          // Upper bridge shelf above TV niche
          sy = H - T - 420 - si * 320;
        } else {
          sy = startY + (availH * (si + 1)) / (shelfCount + 1);
        }
        sy = Math.max(startY + T, Math.min(H - T - 80, sy));
        addMesh({
          role: "shelf",
          cx: toM(bayCenterX),
          cy: toM(sy),
          cz: toM(shelfCenterZ),
          sx: toM(bayW),
          sy: toM(T),
          sz: toM(shelfDepth),
          color: spec.carcassColor,
          materialGroup: "carcass",
        });
      }
    }

    // Hanging rods
    const rods =
      zone.hangingRods ?? (zone.kind === "hanging_double" ? 2 : zone.kind === "hanging_long" ? 1 : 0);
    if (rods > 0) {
      totalRods += rods;
      const rodYs =
        rods >= 2
          ? [H - T - 460, boxBottomY + T + drawerZoneH + (innerH - drawerZoneH - 460) * 0.48]
          : [H - T - 460];
      for (const ry of rodYs) {
        addMesh({
          role: "rod",
          cx: toM(bayCenterX),
          cy: toM(Math.max(boxBottomY + 400, ry)),
          cz: toM(internalCenterZ),
          sx: toM(bayW - 10),
          sy: 0.025,
          sz: 0.025,
          color: "#9aa0a6",
          materialGroup: "metal",
        });
      }
    }

    // Hinged doors per bay (skipped for sliding, open, open_display, tv_niche, water_bar alcove, washer_dryer_stack, bay_desk, or exposed-drawer bases)
    const bayHasHingedDoors =
      !isSliding &&
      spec.doorStyle !== "open" &&
      zone.kind !== "open_display" &&
      zone.kind !== "tv_niche" &&
      zone.kind !== "water_bar" &&
      zone.kind !== "washer_dryer_stack" &&
      zone.kind !== "bay_desk" &&
      !(spec.kind === "bath_vanity" && zone.kind === "vanity_basin" && drawerCount > 0) &&
      !(spec.kind === "bay_window_desk" && zone.kind === "drawers") &&
      !(spec.kind === "kitchen_base" && zone.kind === "drawers");

    if (bayHasHingedDoors) {
      const bayOuterW = bayW + (zi === 0 ? T : T / 2) + (zi === zones.length - 1 ? T : T / 2);
      const leafCount = zone.doorCount ?? (bayOuterW <= 600 ? 1 : 2);
      if (leafCount > 0) {
        const doorH = boxHeight - 2 * DOOR_GAP_MM;
        const leafW = Math.round((bayOuterW - (leafCount + 1) * DOOR_GAP_MM) / leafCount);
        const doorMatGroup: BoxMesh3D["materialGroup"] = isFlutedGlassDoor(spec.doorStyle) ? "glass" : "door"; // Stage 11
        const handleless = isHandlelessDoor(spec.doorStyle); // Stage 11

        addPanel({
          role: "door",
          label: tr(`Door leaf (Bay ${zi + 1})`, `平开门板（第 ${zi + 1} 区）`, `平開門板（第 ${zi + 1} 區）`, `開き扉（区画${zi + 1}）`),
          widthMm: leafW,
          lengthMm: doorH,
          thicknessMm: DT,
          materialGroup: "door",
          color: spec.doorColor,
          grainLock: visibleGrainLock,
          edges: { top: true, bottom: true, left: true, right: true },
          edgeThickness: 2,
          qty: leafCount,
        });

        totalDoorLeaves += leafCount;
        maxDoorLeafW = Math.max(maxDoorLeafW, leafW);
        maxDoorH = Math.max(maxDoorH, doorH);
        totalHinges += leafCount * hingesPerDoor(doorH);
        if (!handleless) totalHandles += leafCount;

        const bayLeftOuter = cursorX - (zi === 0 ? T : T / 2);
        for (let li = 0; li < leafCount; li++) {
          const lx = bayLeftOuter + DOOR_GAP_MM + leafW * (li + 0.5) + li * DOOR_GAP_MM;
          const doorZ = carcassFrontZ + DT / 2 + 1;
          const isLeftHinge = leafCount === 2 ? li === 0 : true;
          const hingeX = isLeftHinge ? lx - leafW / 2 : lx + leafW / 2;
          const swingSign: 1 | -1 = isLeftHinge ? -1 : 1;
          const doorAnim: BoxMesh3D["anim"] = {
            kind: "hinged_door",
            hingeX: toM(hingeX),
            hingeZ: toM(doorZ),
            swingSign,
          };
          addMesh({
            role: "door",
            cx: toM(lx),
            cy: toM(boxBottomY + boxHeight / 2),
            cz: toM(doorZ),
            sx: toM(leafW),
            sy: toM(doorH),
            sz: toM(DT),
            color: spec.doorColor,
            materialGroup: doorMatGroup,
            anim: doorAnim, // Stage 11
          });
          // Sleek vertical bar handle on the meeting edge (omitted for handleless_tall)
          if (!handleless) {
            const handleX = leafCount === 2 ? lx + (li === 0 ? leafW * 0.4 : -leafW * 0.4) : lx + leafW * 0.4;
            const handleY = spec.kind === "kitchen_wall" ? boxBottomY + 110 : Math.min(boxBottomY + boxHeight * 0.5, 1100);
            addMesh({
              role: "handle",
              cx: toM(handleX),
              cy: toM(handleY),
              cz: toM(doorZ + DT / 2 + 10),
              sx: 0.014,
              sy: 0.16,
              sz: 0.018,
              color: "#4b4640",
              materialGroup: "metal",
              anim: doorAnim, // Stage 11: swings with its parent door leaf
            });
          }
        }
      }
    }

    cursorX += bayW + T;
  }

  // Sliding doors span overall width (2 or 3 overlapping leaves)
  if (isSliding) {
    const leaves = W >= 2400 ? 3 : 2;
    const overlapMm = 25;
    const leafW = Math.round((innerW + overlapMm * (leaves - 1)) / leaves);
    const doorH = innerH - 40;
    totalDoorLeaves += leaves;
    maxDoorLeafW = Math.max(maxDoorLeafW, leafW);
    maxDoorH = Math.max(maxDoorH, doorH);
    addPanel({
      role: "door",
      label: tr("Sliding door leaf", "推拉移门门板", "推拉趟門門板", "引き戸扉パネル"),
      widthMm: leafW,
      lengthMm: doorH,
      thicknessMm: DT,
      materialGroup: "door",
      color: spec.doorColor,
      grainLock: visibleGrainLock,
      edges: { top: true, bottom: true, left: true, right: true },
      edgeThickness: 2,
      qty: leaves,
    });
    for (let li = 0; li < leaves; li++) {
      const lx = -innerW / 2 + leafW / 2 + li * ((innerW - leafW) / Math.max(1, leaves - 1));
      const lz = carcassFrontZ - (li % 2 === 0 ? 15 : 42);
      const slideDist = li === 0 ? toM(leafW * 0.65) : li === leaves - 1 ? -toM(leafW * 0.65) : 0;
      addMesh({
        role: "door",
        cx: toM(lx),
        cy: toM(boxBottomY + T + innerH / 2),
        cz: toM(lz),
        sx: toM(leafW),
        sy: toM(doorH),
        sz: toM(DT),
        color: spec.doorColor,
        materialGroup: "door",
        ...(slideDist !== 0 ? { anim: { kind: "sliding_door" as const, slideAxis: "x" as const, slideDist: r3(slideDist) } } : {}), // Stage 11
      });
    }
  }

  // Stage 11: Advanced non-standard extras (L-corner wing, beam notch, tall-door straighteners, interior LED)
  const adv = computeAdvancedCabinetExtras(spec, {
    doorLeafCount: totalDoorLeaves,
    doorHeightMm: maxDoorH,
    doorLeafWidthMm: maxDoorLeafW,
    carcassDepthMm: carcassDepth,
    carcassFrontZMm: carcassFrontZ,
    carcassBackZMm: carcassBackZ,
    boxBottomYMm: boxBottomY,
    boxHeightMm: boxHeight,
  });
  for (const p of adv.panels) {
    panels.push({ ...p, id: `${spec.id}-p${seq++}` });
  }
  for (const m of adv.meshes) {
    addMesh(m);
  }

  // 7. Hardware BOM aggregation
  const hardware: HardwareItem[] = [];
  const pushHw = (kind: HardwareKind, qty: number) => {
    if (qty <= 0) return;
    const entry = HARDWARE_CATALOG[kind];
    const unitPriceCny = entry.prices[spec.hardwareTier];
    hardware.push({
      kind,
      label: entry.label,
      tier: spec.hardwareTier,
      qty,
      unit: entry.unit,
      unitPriceCny,
      totalCny: r2(unitPriceCny * qty),
    });
  };

  pushHw("hinge_soft_close", totalHinges);
  pushHw("drawer_slide_pair", totalDrawers);
  pushHw("hanging_rod", totalRods);
  pushHw("shelf_pin", totalShelves * 4 + (adv.hardwareCounts.shelf_pin ?? 0));
  pushHw("handle", totalHandles + (adv.hardwareCounts.handle ?? 0));
  if (isSliding) pushHw("sliding_track_set", 1);

  // Structural 3-in-1 cam connectors: top (4) + bottom (4) + dividers (4 each) + toe-kick (4)
  const camQty = 8 + dividerCount * 6 + (kick > 0 ? 4 : 0) + (adv.hardwareCounts.cam_connector ?? 0);
  pushHw("cam_connector", camQty);

  if (spec.kind === "kitchen_base" || spec.kind === "kitchen_tall" || spec.kind === "balcony_laundry") {
    pushHw("adjustable_foot", Math.max(4, Math.ceil(W / 600) * 2));
  }
  if ((H >= 1200 && spec.kind !== "kitchen_wall") || spec.kind === "bath_vanity") {
    pushHw("anti_tip_bracket", Math.max(2, Math.ceil(W / 1200)));
  }
  // Stage 11: advanced hardware entries
  pushHw("door_straightener", adv.hardwareCounts.door_straightener ?? 0);
  pushHw("corner_carousel", adv.hardwareCounts.corner_carousel ?? 0);
  pushHw("corner_hinge_165", adv.hardwareCounts.corner_hinge_165 ?? 0);
  pushHw("sensor_led_strip", adv.hardwareCounts.sensor_led_strip ?? 0);

  // 8. Area & edge-banding rollups
  let carcassAreaM2 = 0;
  let doorAreaM2 = 0;
  let backAreaM2 = 0;
  let edgeBandingMm = 0;

  for (const p of panels) {
    const totalA = p.areaM2 * p.qty;
    if (p.materialGroup === "carcass") carcassAreaM2 += totalA;
    else if (p.materialGroup === "door") doorAreaM2 += totalA;
    else backAreaM2 += totalA;
    edgeBandingMm += p.edgeBandMm * p.qty;
  }

  const projectionAreaM2 = r2((W * H) / 1e6 + adv.extraProjectionAreaM2);
  const expandedPanelAreaM2 = r2(carcassAreaM2 + doorAreaM2 + backAreaM2);
  const expandedToProjectionRatio = projectionAreaM2 > 0 ? r2(expandedPanelAreaM2 / projectionAreaM2) : 0;

  return {
    spec,
    panels,
    hardware,
    meshes,
    projectionAreaM2,
    expandedPanelAreaM2,
    carcassAreaM2: r2(carcassAreaM2),
    doorAreaM2: r2(doorAreaM2),
    backAreaM2: r2(backAreaM2),
    edgeBandingM: r2(edgeBandingMm / 1000),
    expandedToProjectionRatio,
  };
}
