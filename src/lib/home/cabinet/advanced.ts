// Stage 11: Advanced Non-Standard Custom Cabinetry Engine
// - L-Shaped Corner Return (`cornerWingMm`) with corner blind/carousel panels & hardware
// - Ceiling-Beam Notch Cutout (`beamNotchMm`: { widthMm, heightMm }) for full-height wardrobes avoiding beams
// - Tall Door Straightener Bars (门板拉直器) auto-added to hardware BOM when door height > 2200mm
// - Interior Motion-Sensor LED Strips (`interiorLed`) + Zone Reorder (up/down) helpers
// - Extended Door Front Styles (`flat`, `shaker`, `fluted_glass`, `handleless_tall`)
import { tr } from "../electric/labels";
import type { I18n } from "../types";
import type {
  BoxMesh3D,
  CabinetSpec,
  DoorStyle,
  HardwareKind,
  PanelPart,
  ZoneConfig,
} from "./types";

/** Door height threshold (mm) above which aluminium anti-warp door straightener bars are mandatory. */
export const TALL_DOOR_STRAIGHTENER_THRESHOLD_MM = 2200;

export const CORNER_WING_MIN_MM = 600;
export const CORNER_WING_MAX_MM = 2400;

export const BEAM_NOTCH_MIN_MM = 80;
export const BEAM_NOTCH_MAX_W_MM = 800;
export const BEAM_NOTCH_MAX_H_MM = 650;

export function isFlutedGlassDoor(style: DoorStyle): boolean {
  return style === "fluted_glass" || style === "glass_alu";
}

export function isHandlelessDoor(style: DoorStyle): boolean {
  return style === "handleless_tall";
}

/** Reorder a zone up (-1) or down (+1) immutably inside a cabinet's zone list. */
export function reorderCabinetZones(
  zones: ZoneConfig[],
  index: number,
  direction: "up" | "down",
): ZoneConfig[] {
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= zones.length || target < 0 || target >= zones.length) {
    return zones;
  }
  const next = [...zones];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

export type AdvancedCabinetExtras = {
  panels: Omit<PanelPart, "id">[];
  meshes: Omit<BoxMesh3D, "id">[];
  hardwareCounts: Partial<Record<HardwareKind, number>>;
  extraProjectionAreaM2: number;
  straightenerCount: number;
  ledMeters: number;
  beamNotchNote?: I18n;
  cornerNote?: I18n;
  straightenerNote?: I18n;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const toM = (mm: number) => mm / 1000;

function edgeBandLenMm(
  w: number,
  l: number,
  edges: { top: boolean; bottom: boolean; left: boolean; right: boolean },
): number {
  return (edges.top ? w : 0) + (edges.bottom ? w : 0) + (edges.left ? l : 0) + (edges.right ? l : 0);
}

/**
 * Compute all Stage 11 non-standard extras for a single CabinetSpec:
 * - L-shaped corner return wing panels, hardware (270° corner carousel or 165° hinges), and 3D meshes
 * - Ceiling-beam top notch cutout filler panel & 3D notch visual highlight
 * - Automatic door straightener bar count for tall doors > 2200mm
 * - Interior motion-sensor LED strip BOM + 3D warm emissive bar meshes
 */
export function computeAdvancedCabinetExtras(
  spec: CabinetSpec,
  baseInfo: {
    doorLeafCount: number;
    doorHeightMm: number;
    doorLeafWidthMm: number;
    carcassDepthMm: number;
    carcassFrontZMm: number;
    carcassBackZMm: number;
    boxBottomYMm: number;
    boxHeightMm: number;
  },
): AdvancedCabinetExtras {
  const panels: Omit<PanelPart, "id">[] = [];
  const meshes: Omit<BoxMesh3D, "id">[] = [];
  const hardwareCounts: Partial<Record<HardwareKind, number>> = {};

  const W = spec.widthMm;
  const H = spec.heightMm;
  const D = spec.depthMm;
  const T = spec.carcassThicknessMm;
  const BT = spec.backThicknessMm;
  const DT = spec.doorThicknessMm;
  const kick = spec.kind === "kitchen_wall" ? 0 : spec.toeKickMm;
  const visibleGrainLock = spec.grainDirection !== "none";

  const pushPanel = (p: {
    role: PanelPart["role"];
    label: I18n;
    widthMm: number;
    lengthMm: number;
    thicknessMm: number;
    materialGroup: PanelPart["materialGroup"];
    color: string;
    grainLock: boolean;
    edges: { top: boolean; bottom: boolean; left: boolean; right: boolean };
    edgeThickness: 1 | 2;
    qty: number;
  }) => {
    const widthMm = Math.max(40, Math.round(p.widthMm));
    const lengthMm = Math.max(40, Math.round(p.lengthMm));
    panels.push({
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
      edgeBandMm: edgeBandLenMm(widthMm, lengthMm, p.edges),
      edgeBandThicknessMm: p.edgeThickness,
      qty: p.qty,
      areaM2: (widthMm * lengthMm) / 1e6,
    });
  };

  let extraProjectionAreaM2 = 0;
  let straightenerCount = 0;
  let ledMeters = 0;
  let beamNotchNote: I18n | undefined;
  let cornerNote: I18n | undefined;
  let straightenerNote: I18n | undefined;

  // ── 1. L-Shaped Corner Return Wing (cornerWingMm) ───────────────────────────
  const wingLenMm =
    typeof spec.cornerWingMm === "number" && spec.cornerWingMm >= CORNER_WING_MIN_MM
      ? Math.min(CORNER_WING_MAX_MM, Math.round(spec.cornerWingMm))
      : 0;

  if (wingLenMm > 0) {
    const wingDepthMm = Math.min(D, Math.max(320, baseInfo.carcassDepthMm));
    const wingInnerLenMm = Math.max(200, wingLenMm - 2 * T);
    const wingH = spec.kind === "kitchen_wall" ? baseInfo.boxHeightMm : H;
    const wingSideSign = spec.cornerWingSide === "left" ? -1 : 1; // default right end returns forward (+Z)
    extraProjectionAreaM2 = r2((wingLenMm * H) / 1e6);

    // Corner blind filler strip (prevents adjacent drawer/door handle collision at 90° inner corner)
    const fillerW = 65;
    pushPanel({
      role: "corner_blind_filler",
      label: tr("L-corner blind filler strip", "L型转角封边假门条", "L型轉角封邊假門條", "L字コーナーフィラー材"),
      widthMm: fillerW,
      lengthMm: baseInfo.boxHeightMm,
      thicknessMm: DT,
      materialGroup: "door",
      color: spec.doorColor,
      grainLock: visibleGrainLock,
      edges: { top: true, bottom: true, left: true, right: true },
      edgeThickness: 2,
      qty: 1,
    });

    // Return wing end side + inner corner partition
    pushPanel({
      role: "corner_wing_side",
      label: tr("L-corner wing side panels", "L型转角副柜侧板", "L型轉角副櫃側板", "L字袖キャビネット側板"),
      widthMm: wingDepthMm,
      lengthMm: wingH,
      thicknessMm: T,
      materialGroup: "carcass",
      color: spec.carcassColor,
      grainLock: visibleGrainLock,
      edges: { top: true, bottom: true, left: true, right: false },
      edgeThickness: 1,
      qty: 2,
    });

    // Return wing top + bottom + 2 adjustable shelves
    const wingShelfCount = spec.kind === "kitchen_base" ? 1 : Math.max(2, Math.floor(baseInfo.boxHeightMm / 600));
    pushPanel({
      role: "corner_wing_shelf",
      label: tr("L-corner wing top/bottom & shelves", "L型转角副柜顶底及层板", "L型轉角副櫃頂底及層板", "L字袖天板・底板・棚板"),
      widthMm: wingDepthMm,
      lengthMm: wingInnerLenMm,
      thicknessMm: T,
      materialGroup: "carcass",
      color: spec.carcassColor,
      grainLock: false,
      edges: { top: false, bottom: false, left: true, right: false },
      edgeThickness: 1,
      qty: 2 + wingShelfCount,
    });

    // Return wing back panel
    pushPanel({
      role: "back",
      label: tr("L-corner wing back panel", "L型转角副柜背板", "L型轉角副櫃背板", "L字袖背板"),
      widthMm: Math.min(1180, wingInnerLenMm + 16),
      lengthMm: Math.max(200, baseInfo.boxHeightMm - 2 * T + 16),
      thicknessMm: BT,
      materialGroup: "back",
      color: spec.carcassColor,
      grainLock: false,
      edges: { top: false, bottom: false, left: false, right: false },
      edgeThickness: 1,
      qty: 1,
    });

    // Return wing door leaves (1 or 2 leaves facing inward towards the L-corner)
    const wingHasDoors = spec.doorStyle !== "open";
    const wingLeaves = wingHasDoors ? (wingLenMm <= 900 ? 1 : 2) : 0;
    const wingDoorH = baseInfo.boxHeightMm - 4;
    if (wingLeaves > 0) {
      const leafW = Math.round((wingLenMm - fillerW - (wingLeaves + 1) * 2) / wingLeaves);
      pushPanel({
        role: "corner_wing_door",
        label: tr("L-corner return door leaf", "L型转角副柜门板", "L型轉角副櫃門板", "L字袖開き扉"),
        widthMm: leafW,
        lengthMm: wingDoorH,
        thicknessMm: DT,
        materialGroup: "door",
        color: spec.doorColor,
        grainLock: visibleGrainLock,
        edges: { top: true, bottom: true, left: true, right: true },
        edgeThickness: 2,
        qty: wingLeaves,
      });

      // Hardware for L-corner
      if (spec.kind === "kitchen_base") {
        hardwareCounts.corner_carousel = (hardwareCounts.corner_carousel ?? 0) + 1;
      } else {
        hardwareCounts.corner_hinge_165 = (hardwareCounts.corner_hinge_165 ?? 0) + Math.max(3, wingLeaves * 3);
      }
      hardwareCounts.handle = (hardwareCounts.handle ?? 0) + (isHandlelessDoor(spec.doorStyle) ? 0 : wingLeaves);
      hardwareCounts.cam_connector = (hardwareCounts.cam_connector ?? 0) + 10;
      hardwareCounts.shelf_pin = (hardwareCounts.shelf_pin ?? 0) + wingShelfCount * 4;

      if (wingDoorH > TALL_DOOR_STRAIGHTENER_THRESHOLD_MM) {
        straightenerCount += wingLeaves;
      }
    }

    // 3D Return Wing Meshes extending forward (+Z) from the left or right outer edge of the main cabinet
    const wingCenterX = wingSideSign * (W / 2 - wingDepthMm / 2);
    const wingStartZ = baseInfo.carcassFrontZMm;
    const wingCenterZ = wingStartZ + wingLenMm / 2;

    // Outer carcass box for return wing (back + 2 sides + top + bottom)
    meshes.push({
      role: "corner_wing_side",
      cx: toM(wingSideSign * (W / 2 - T / 2)),
      cy: toM(wingH / 2),
      cz: toM(wingCenterZ),
      sx: toM(T),
      sy: toM(wingH),
      sz: toM(wingLenMm),
      color: spec.carcassColor,
      materialGroup: "carcass",
    });
    meshes.push({
      role: "corner_wing_side",
      cx: toM(wingCenterX),
      cy: toM(wingH / 2),
      cz: toM(wingStartZ + wingLenMm - T / 2),
      sx: toM(wingDepthMm),
      sy: toM(wingH),
      sz: toM(T),
      color: spec.carcassColor,
      materialGroup: "carcass",
    });
    // Top & bottom of return wing
    meshes.push({
      role: "corner_wing_shelf",
      cx: toM(wingCenterX),
      cy: toM(baseInfo.boxBottomYMm + T / 2),
      cz: toM(wingCenterZ),
      sx: toM(wingDepthMm - T),
      sy: toM(T),
      sz: toM(wingInnerLenMm),
      color: spec.carcassColor,
      materialGroup: "carcass",
    });
    meshes.push({
      role: "corner_wing_shelf",
      cx: toM(wingCenterX),
      cy: toM(H - T / 2),
      cz: toM(wingCenterZ),
      sx: toM(wingDepthMm - T),
      sy: toM(T),
      sz: toM(wingInnerLenMm),
      color: spec.carcassColor,
      materialGroup: "carcass",
    });
    // Shelves inside return wing
    for (let si = 0; si < wingShelfCount; si++) {
      const sy = baseInfo.boxBottomYMm + T + ((baseInfo.boxHeightMm - 2 * T) * (si + 1)) / (wingShelfCount + 1);
      meshes.push({
        role: "corner_wing_shelf",
        cx: toM(wingCenterX),
        cy: toM(sy),
        cz: toM(wingCenterZ),
        sx: toM(wingDepthMm - 36),
        sy: toM(T),
        sz: toM(wingInnerLenMm),
        color: spec.carcassColor,
        materialGroup: "carcass",
      });
    }
    // Corner blind filler mesh
    const wingDoorFaceX = wingCenterX - wingSideSign * (wingDepthMm / 2 + DT / 2);
    meshes.push({
      role: "corner_blind_filler",
      cx: toM(wingDoorFaceX),
      cy: toM(baseInfo.boxBottomYMm + baseInfo.boxHeightMm / 2),
      cz: toM(wingStartZ + fillerW / 2),
      sx: toM(DT),
      sy: toM(wingDoorH),
      sz: toM(fillerW),
      color: spec.doorColor,
      materialGroup: "door",
    });

    // Return wing hinged door leaves (with animation pivot metadata!)
    if (wingLeaves > 0) {
      const availZ = wingLenMm - fillerW - (wingLeaves + 1) * 2;
      const leafZ = availZ / wingLeaves;
      const doorMatGroup: BoxMesh3D["materialGroup"] = isFlutedGlassDoor(spec.doorStyle) ? "glass" : "door";
      for (let li = 0; li < wingLeaves; li++) {
        const lz = wingStartZ + fillerW + 2 + leafZ * (li + 0.5) + li * 2;
        const hingeZ = li === 0 ? lz - leafZ / 2 : lz + leafZ / 2;
        const swingSign: 1 | -1 = wingSideSign === 1 ? (li === 0 ? -1 : 1) : li === 0 ? 1 : -1;
        meshes.push({
          role: "corner_wing_door",
          cx: toM(wingDoorFaceX),
          cy: toM(baseInfo.boxBottomYMm + baseInfo.boxHeightMm / 2),
          cz: toM(lz),
          sx: toM(DT),
          sy: toM(wingDoorH),
          sz: toM(leafZ),
          color: spec.doorColor,
          materialGroup: doorMatGroup,
          anim: {
            kind: "hinged_door",
            hingeX: toM(wingDoorFaceX),
            hingeZ: toM(hingeZ),
            swingSign,
          },
        });
      }
    }

    cornerNote = tr(
      `L-shaped corner return (${wingLenMm}mm ${spec.cornerWingSide === "left" ? "left" : "right"} wing): includes 65mm anti-collision corner filler + ${spec.kind === "kitchen_base" ? "270° corner pull-out carousel" : "165° wide-angle corner hinges"}.`,
      `L型转角延伸（${spec.cornerWingSide === "left" ? "左侧" : "右侧"} ${wingLenMm}mm）：已配置 65mm 转角防撞假门条及${spec.kind === "kitchen_base" ? "270°转角飞碟拉篮" : "165°大角度转角铰链"}。`,
      `L型轉角延伸（${spec.cornerWingSide === "left" ? "左側" : "右側"} ${wingLenMm}mm）：已配置 65mm 轉角防撞假門條及${spec.kind === "kitchen_base" ? "270°轉角飛碟拉籃" : "165°大角度轉角門鉸"}。`,
      `L字コーナー袖（${wingLenMm}mm）：干渉防止65mmフィラー材および${spec.kind === "kitchen_base" ? "コーナー回転バスケット" : "165°広角コーナー丁番"}を計上済み。`,
    );
  }

  // ── 2. Ceiling-Beam Notch Cutout (beamNotchMm) ──────────────────────────────
  if (spec.beamNotchMm && spec.beamNotchMm.widthMm >= BEAM_NOTCH_MIN_MM && spec.beamNotchMm.heightMm >= BEAM_NOTCH_MIN_MM) {
    const bw = Math.min(Math.min(BEAM_NOTCH_MAX_W_MM, Math.round(W * 0.45)), Math.round(spec.beamNotchMm.widthMm));
    const bh = Math.min(Math.min(BEAM_NOTCH_MAX_H_MM, Math.round(H * 0.35)), Math.round(spec.beamNotchMm.heightMm));

    // Top beam closure filler & notched trim panel
    pushPanel({
      role: "beam_notch_filler",
      label: tr("Ceiling-beam notch closure strip", "顶梁避让异形封板", "頂樑避讓異形封板", "梁欠き込み化粧フィラー"),
      widthMm: bh,
      lengthMm: bw,
      thicknessMm: DT,
      materialGroup: "door",
      color: spec.doorColor,
      grainLock: visibleGrainLock,
      edges: { top: true, bottom: true, left: true, right: true },
      edgeThickness: 2,
      qty: 1,
    });
    pushPanel({
      role: "beam_notch_filler",
      label: tr("Ceiling-beam underside soffit board", "顶梁底部收口衬板", "頂樑底部收口襯板", "梁下受け板"),
      widthMm: baseInfo.carcassDepthMm,
      lengthMm: bw,
      thicknessMm: T,
      materialGroup: "carcass",
      color: spec.carcassColor,
      grainLock: false,
      edges: { top: false, bottom: false, left: true, right: false },
      edgeThickness: 1,
      qty: 1,
    });

    // 3D visual beam-notch recessed block at top-right corner of the cabinet
    meshes.push({
      role: "beam_notch_filler",
      cx: toM(W / 2 - bw / 2),
      cy: toM(H - bh / 2),
      cz: toM(baseInfo.carcassFrontZMm + DT / 2 + 0.5),
      sx: toM(bw),
      sy: toM(bh),
      sz: toM(DT + 6),
      color: "#cbd5e1",
      materialGroup: "carcass",
    });

    beamNotchNote = tr(
      `Ceiling-beam notch (${bw}×${bh}mm) configured at upper corner: factory CNC pre-cuts side/back panels and supplies flush top closure strip.`,
      `顶部结构梁避让切角（宽 ${bw}×高 ${bh}mm）：工厂 CNC 异形开槽预切侧板与背板，并配套同色封口条严丝合缝。`,
      `頂部結構樑避讓切角（闊 ${bw}×高 ${bh}mm）：工廠 CNC 異形開槽預切側板與背板，並配套同色封口條嚴絲合縫。`,
      `天井梁欠き込み加工（幅${bw}×高${bh}mm）：工場CNCにて側板・背板を切欠き加工し、同色フィラー材で隙間なく納めます。`,
    );
  }

  // ── 3. Automatic Tall-Door Straightener Bars (> 2200mm) ─────────────────────
  if (
    spec.doorStyle !== "open" &&
    baseInfo.doorLeafCount > 0 &&
    baseInfo.doorHeightMm > TALL_DOOR_STRAIGHTENER_THRESHOLD_MM
  ) {
    // 1 straightener bar per standard tall leaf; 2 bars if a single leaf is unusually wide (>= 550mm)
    const barsPerLeaf = baseInfo.doorLeafWidthMm >= 550 ? 2 : 1;
    straightenerCount += baseInfo.doorLeafCount * barsPerLeaf;
  }

  if (straightenerCount > 0) {
    hardwareCounts.door_straightener = straightenerCount;
    straightenerNote = tr(
      `Tall doors (${baseInfo.doorHeightMm}mm > 2200mm): automatically added ${straightenerCount} embedded aluminium door straightener bar(s) to prevent warping.`,
      `一门到顶超高门板（${baseInfo.doorHeightMm}mm > 2200mm）：已自动配齐 ${straightenerCount} 根嵌入式铝合金门板拉直器，防止长期使用变形翘曲。`,
      `一門到頂超高門板（${baseInfo.doorHeightMm}mm > 2200mm）：已自動配齊 ${straightenerCount} 根嵌入式鋁合金門板拉直器，防止長期使用變形翹曲。`,
      `トール扉（${baseInfo.doorHeightMm}mm > 2200mm）：反り防止用の埋込アルミ反り止め金具（${straightenerCount}本）を自動追加しました。`,
    );
  }

  // ── 4. Interior Motion-Sensor LED Strips (interiorLed) ──────────────────────
  if (spec.interiorLed) {
    const bayCount = Math.max(1, spec.zones.length);
    const usableW = Math.max(200, W - 2 * T);
    ledMeters = r2((usableW * 0.9) / 1000 + (wingLenMm > 0 ? (wingLenMm * 0.8) / 1000 : 0));
    hardwareCounts.sensor_led_strip = bayCount + (wingLenMm > 0 ? 1 : 0);

    // 3D warm emissive LED strips tucked under the top panel of each bay
    meshes.push({
      role: "rod",
      cx: 0,
      cy: toM(H - T - 14),
      cz: toM(baseInfo.carcassFrontZMm - 55),
      sx: toM(Math.max(200, W - 2 * T - 20)),
      sy: 0.012,
      sz: 0.016,
      color: "#fde68a",
      materialGroup: "led",
    });
  }

  return {
    panels,
    meshes,
    hardwareCounts,
    extraProjectionAreaM2,
    straightenerCount,
    ledMeters,
    beamNotchNote,
    cornerNote,
    straightenerNote,
  };
}
