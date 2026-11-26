// Stage 8: Deterministic parametric staircase geometry (straight / L-shaped / U-shaped)
// with Blondel comfort (2h + b in [600, 630] mm), headroom & household safety validation.
import { tr } from "../electric/labels";
import type { Household, I18n, Pt } from "../types";
import type {
  StairGeometry,
  StairKind,
  StairMaterial,
  StairSpec,
  StairStepBox,
  StairValidation,
  StairValidationIssue,
} from "./types";

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export const STAIR_KIND_LABEL: Record<StairKind, I18n> = {
  straight: tr("Straight flight", "直跑楼梯", "直跑樓梯", "直階段"),
  l_shaped: tr("L-shaped (90° landing)", "L 形转角楼梯（90° 平台）", "L 形轉角樓梯（90° 平台）", "L字（かね折れ）階段"),
  u_shaped: tr("U-shaped (180° switchback)", "U 形双跑楼梯（180° 折返）", "U 形雙跑樓梯（180° 折返）", "U字（折り返し）階段"),
  spiral: tr("Spiral (helical column)", "旋转楼梯（中柱螺旋）", "旋轉樓梯（中柱螺旋）", "らせん階段（中柱式）"),
};

export const STAIR_MATERIAL_LABEL: Record<StairMaterial, I18n> = {
  oak_steel: tr("Oak treads + matte steel stringer", "橡木踏板 + 钢结构斜梁", "橡木踏板 + 鋼結構斜樑", "オーク踏板＋スチールささら桁"),
  concrete_wood: tr("Concrete base + solid wood cladding", "现浇混凝土 + 实木包覆", "現澆混凝土 + 實木包覆", "RC下地＋無垢木仕上げ"),
  floating_oak: tr("Cantilevered floating oak", "悬浮钢木踏步（极简）", "懸浮鋼木踏步（極簡）", "片持ちフローティングオーク"),
  glass_steel: tr("Steel + tempered glass balustrade", "钢木 + 钢化玻璃护栏", "鋼木 + 鋼化玻璃護欄", "スチール＋強化ガラス手すり"),
};

const MATERIAL_PALETTE: Record<StairMaterial, { tread: string; riser: string; stringer: string; rail: string }> = {
  oak_steel: { tread: "#c8a378", riser: "#dfd4c3", stringer: "#2f3338", rail: "#2f3338" },
  concrete_wood: { tread: "#b78f65", riser: "#e8e3da", stringer: "#d6d0c6", rail: "#6a523c" },
  floating_oak: { tread: "#c59e72", riser: "#c59e72", stringer: "#36393d", rail: "#36393d" },
  glass_steel: { tread: "#c9a882", riser: "#e3ddd3", stringer: "#272a2e", rail: "#8ab4c9" },
};

function transformLocalPt(lx: number, lz: number, origin: Pt, rad: number): Pt {
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: round3(origin.x + lx * cos - lz * sin),
    z: round3(origin.z + lx * sin + lz * cos),
  };
}

/**
 * Evaluate Blondel comfort (2h + b), max riser, min tread, headroom & household accessibility.
 */
export function validateStairSpec(params: {
  spec: StairSpec;
  riserCount: number;
  riserHeightMm: number;
  treadDepthMm: number;
  headroomM: number;
  household?: Household;
}): StairValidation {
  const { spec, riserCount, riserHeightMm, treadDepthMm, headroomM, household } = params;
  const blondelMm = round1(2 * riserHeightMm + treadDepthMm);
  const pitchDeg = round1((Math.atan2(riserHeightMm, treadDepthMm) * 180) / Math.PI);

  const members = household?.members ?? [];
  const hasElderlyOrMobility = members.some((m) => m.age === "senior" || Boolean(m.mobility));
  const hasChildren = members.some((m) => m.age === "infant" || m.age === "child");
  const requiresHandrail = hasElderlyOrMobility || hasChildren || spec.floorToFloorM >= 1.0;

  let blondelStatus: StairValidation["blondelStatus"] = "ideal";
  if (blondelMm < 600 || blondelMm > 630) {
    blondelStatus = blondelMm >= 580 && blondelMm <= 650 ? "acceptable" : "uncomfortable";
  }

  const issues: StairValidationIssue[] = [];

  if (blondelStatus === "uncomfortable") {
    issues.push({
      id: `${spec.id}-blondel`,
      level: "risk",
      message: tr(
        `Blondel comfort check failed: 2h + b = ${blondelMm} mm (ideal range 600–630 mm). Adjust riser height (${round1(riserHeightMm)} mm) or tread depth (${treadDepthMm} mm).`,
        `楼梯舒适度（布隆代尔公式）不达标：2h + b = ${blondelMm} mm（舒适区间 600–630 mm），当前踏高 ${round1(riserHeightMm)} mm、踏深 ${treadDepthMm} mm，上下楼易累或踩空。`,
        `樓梯舒適度（布隆代爾公式）唔達標：2h + b = ${blondelMm} mm（舒適區間 600–630 mm），現時踏高 ${round1(riserHeightMm)} mm、踏深 ${treadDepthMm} mm。`,
        `ブロンデル快適値不適合：2h+b = ${blondelMm} mm（理想 600〜630mm）。蹴上げ（${round1(riserHeightMm)}mm）または踏面（${treadDepthMm}mm）を調整してください。`,
      ),
    });
  } else if (blondelStatus === "acceptable") {
    issues.push({
      id: `${spec.id}-blondel-warn`,
      level: "warn",
      message: tr(
        `Blondel value 2h + b = ${blondelMm} mm is slightly outside the ideal 600–630 mm band; fine-tune step count or tread depth for optimal stride.`,
        `布隆代尔值 2h + b = ${blondelMm} mm 略偏离 600–630 mm 黄金区间，微调踏步数或踏深脚感更舒适。`,
        `布隆代爾值 2h + b = ${blondelMm} mm 略偏離 600–630 mm 黃金區間，微調踏步數或踏深腳感更舒適。`,
        `ブロンデル値 2h+b = ${blondelMm} mm は理想帯（600〜630mm）からやや外れています。段数か踏面の微調整を推奨します。`,
      ),
    });
  }

  if (riserHeightMm > 185) {
    issues.push({
      id: `${spec.id}-riser-high`,
      level: "risk",
      message: tr(
        `Riser height ${round1(riserHeightMm)} mm exceeds residential safety max (185 mm). Add 1–2 risers to reduce step height.`,
        `单步踏高 ${round1(riserHeightMm)} mm 超过住宅安全上限 185 mm，建议增加 1–2 步降低爬楼坡度。`,
        `單步踏高 ${round1(riserHeightMm)} mm 超過住宅安全上限 185 mm，建議增加 1–2 步降低坡度。`,
        `蹴上げ高さ ${round1(riserHeightMm)} mm が安全上限（185mm）を超えています。段数を1〜2段増やしてください。`,
      ),
    });
  } else if ((hasElderlyOrMobility || hasChildren) && riserHeightMm > 170) {
    issues.push({
      id: `${spec.id}-riser-elderly`,
      level: "warn",
      message: tr(
        `Household includes seniors/children: riser height ${round1(riserHeightMm)} mm is steep for knees; target ≤ 165–170 mm.`,
        `家有长者或小孩：当前踏高 ${round1(riserHeightMm)} mm 偏高，建议控制在 165–170 mm 以内更省力护膝。`,
        `屋企有長者或小朋友：現時踏高 ${round1(riserHeightMm)} mm 偏高，建議控制喺 165–170 mm 以內更護膝。`,
        `高齢者・お子様がいる世帯では蹴上げ ${round1(riserHeightMm)} mm は高めです。165〜170mm以下を推奨します。`,
      ),
    });
  }

  if (treadDepthMm < 250) {
    issues.push({
      id: `${spec.id}-tread-narrow`,
      level: "risk",
      message: tr(
        `Tread depth ${treadDepthMm} mm is below safety minimum (250 mm) — high slip/trip hazard when descending.`,
        `踏面深度 ${treadDepthMm} mm 小于安全下限 250 mm，下楼时脚掌悬空易踩滑。`,
        `踏面深度 ${treadDepthMm} mm 低於安全下限 250 mm，落樓梯時腳掌懸空易踩滑。`,
        `踏面奥行 ${treadDepthMm} mm が安全最小値（250mm）未満です。降段時の踏み外しリスクがあります。`,
      ),
    });
  }

  if (headroomM < 2.0) {
    issues.push({
      id: `${spec.id}-headroom`,
      level: "risk",
      message: tr(
        `Clear headroom ${round2(headroomM)} m is below 2.0 m minimum — enlarge the stairwell floor opening to prevent head strikes.`,
        `楼梯净空高度仅 ${round2(headroomM)} m（低于 2.0 m 规范下限），请加长楼板楼梯洞口防碰头。`,
        `樓梯淨空高度得 ${round2(headroomM)} m（低於 2.0 m 下限），請加長樓板洞口防撞頭。`,
        `頭上有効高さ ${round2(headroomM)} m が2.0m未満です。吹き抜け開口を広げて頭打ちを防止してください。`,
      ),
    });
  }

  if (spec.widthM < 0.85) {
    issues.push({
      id: `${spec.id}-width`,
      level: "warn",
      message: tr(
        `Clear stair width ${round2(spec.widthM)} m is tight (< 0.85 m); moving beds/sofas upstairs will be difficult (≥ 0.95 m recommended).`,
        `楼梯净宽仅 ${round2(spec.widthM)} m（偏窄），大型家具上楼困难，建议至少 0.95–1.05 m。`,
        `樓梯淨寬得 ${round2(spec.widthM)} m（偏窄），大型傢俬上樓困難，建議至少 0.95–1.05 m。`,
        `階段有効幅 ${round2(spec.widthM)} m は狭めです（0.95m以上を推奨、大型家具の搬入に支障）。`,
      ),
    });
  }

  if (requiresHandrail && !spec.hasHandrail) {
    issues.push({
      id: `${spec.id}-handrail`,
      level: hasElderlyOrMobility || hasChildren ? "risk" : "warn",
      message: hasElderlyOrMobility || hasChildren
        ? tr(
            "Mandatory handrail missing: household has seniors or children — install continuous 900 mm handrail + child-safe vertical balusters (gap ≤ 110 mm).",
            "缺少安全扶手：家有长者或儿童，必须安装连续 900 mm 高扶手与竖向栏杆（净距 ≤ 110 mm 防卡头/攀爬）。",
            "缺少安全扶手：屋企有長者或小朋友，必須安裝連續 900 mm 高扶手及豎向欄杆（淨距 ≤ 110 mm）。",
            "手すり未設置：高齢者・お子様がいるため連続手すり（高さ900mm）と縦格子（隙間110mm以下）が必須です。",
          )
        : tr(
            "Handrail is disabled — a continuous 900 mm handrail is required for full-storey staircases.",
            "当前未启用楼梯扶手：整层楼梯建议标配 900 mm 高连续扶手保障夜间上下楼安全。",
            "現時未啟用樓梯扶手：整層樓梯建議標配 900 mm 高連續扶手保障安全。",
            "手すりがオフです。階高のある階段には連続手すり（高さ900mm）の設置が必要です。",
          ),
    });
  }

  const passed = !issues.some((i) => i.level === "risk");
  return {
    passed,
    blondelMm,
    blondelStatus,
    riserHeightMm: round1(riserHeightMm),
    treadDepthMm: round1(treadDepthMm),
    riserCount,
    pitchDeg,
    headroomM: round2(headroomM),
    requiresHandrail,
    issues,
  };
}

/**
 * Deterministic 3D + 2D staircase geometry builder supporting straight, L-shaped & U-shaped stairs.
 */
export function computeStairGeometry(
  spec: StairSpec,
  opts: { household?: Household; ceilingHeightM?: number } = {},
): StairGeometry {
  const widthM = clamp(spec.widthM || 1.0, 0.75, 1.8);
  const riseM = clamp(spec.floorToFloorM || 3.0, 2.2, 4.8);
  const targetRiserMm = clamp(spec.targetRiserMm ?? 172, 130, 220);
  const treadDepthMm = clamp(spec.treadDepthMm ?? 280, 200, 360);
  const riserCount = Math.max(4, Math.round((riseM * 1000) / targetRiserMm));
  const riserHeightMm = (riseM * 1000) / riserCount;
  const hM = riserHeightMm / 1000;
  const bM = treadDepthMm / 1000;
  const slabM = clamp(spec.slabThicknessM ?? 0.18, 0.1, 0.45);
  const clearCeilingM = opts.ceilingHeightM ?? Math.max(2.1, riseM - slabM);
  const turnSign = spec.turnDirection === "left" ? -1 : 1;
  const splitRatio = clamp(spec.splitRatio ?? 0.5, 0.25, 0.75);
  const landingDepthM = clamp(spec.landingDepthM ?? widthM, 0.85, 2.0);
  const rad = ((spec.rotationDeg || 0) * Math.PI) / 180;
  const pal = MATERIAL_PALETTE[spec.material ?? "oak_steel"];
  const treadThick = 0.045;
  const railH = 0.9;

  const boxes: StairStepBox[] = [];
  const addBox = (
    id: string,
    kind: StairStepBox["kind"],
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    localRotY: number,
    color: string,
  ) => {
    const wp = transformLocalPt(lx, lz, spec.origin, rad);
    boxes.push({
      id,
      kind,
      cx: wp.x,
      cy: round3(ly),
      cz: wp.z,
      sx: round3(sx),
      sy: round3(sy),
      sz: round3(sz),
      rotY: round3(localRotY - rad),
      color,
    });
  };

  // Helper to generate one linear flight starting at local (sx, sy, sz) going along heading angle `dir` (0 = +Z, +PI/2 = +X, PI = -Z, -PI/2 = -X)
  const addFlight = (
    prefix: string,
    startX: number,
    startY: number,
    startZ: number,
    count: number,
    dirRad: number,
  ) => {
    const dx = Math.sin(dirRad);
    const dz = Math.cos(dirRad);
    // Lateral perpendicular vector (right of travel)
    const rx = Math.cos(dirRad);
    const rz = -Math.sin(dirRad);

    for (let i = 0; i < count; i++) {
      const dist = (i + 0.5) * bM;
      const topY = startY + (i + 1) * hM;
      const cx = startX + dx * dist;
      const cz = startZ + dz * dist;

      // Tread slab
      addBox(`${prefix}-t-${i}`, "tread", cx, topY - treadThick / 2, cz, widthM, treadThick, bM + 0.02, dirRad, pal.tread);

      // Riser kickplate (skip for cantilevered floating_oak)
      if (spec.material !== "floating_oak") {
        const riserDist = i * bM + 0.012;
        addBox(
          `${prefix}-r-${i}`,
          "riser",
          startX + dx * riserDist,
          startY + (i + 0.5) * hM,
          startZ + dz * riserDist,
          widthM - 0.02,
          hM,
          0.024,
          dirRad,
          pal.riser,
        );
      }

      // Handrail posts every 3 steps + first & last step
      if (spec.hasHandrail && (i === 0 || i === count - 1 || i % 3 === 0)) {
        for (const side of [-1, 1]) {
          const px = cx + rx * side * (widthM / 2 - 0.03);
          const pz = cz + rz * side * (widthM / 2 - 0.03);
          addBox(`${prefix}-p-${i}-${side > 0 ? "r" : "l"}`, "post", px, topY + railH / 2, pz, 0.036, railH, 0.036, dirRad, pal.rail);
        }
      }
    }

    // Side stringers & top handrail bars along flight span
    const flightRun = count * bM;
    const flightRise = count * hM;
    const midDist = flightRun / 2;
    const midY = startY + flightRise / 2;
    for (const side of [-1, 1]) {
      const sx = startX + dx * midDist + rx * side * (widthM / 2 - 0.025);
      const sz = startZ + dz * midDist + rz * side * (widthM / 2 - 0.025);
      addBox(`${prefix}-str-${side > 0 ? "r" : "l"}`, "stringer", sx, midY - 0.06, sz, 0.045, 0.16, Math.max(0.2, flightRun), dirRad, pal.stringer);
      if (spec.hasHandrail) {
        addBox(`${prefix}-rail-${side > 0 ? "r" : "l"}`, "handrail", sx, midY + railH + hM * 0.4, sz, 0.045, 0.05, Math.max(0.2, flightRun + 0.06), dirRad, pal.rail);
      }
    }
  };

  let totalRunM = 0;
  let footprintAreaM2 = 0;
  let localFootprint: Pt[] = [];
  let landingInfo: StairGeometry["landing"];
  let effectiveTreadDepthMm = treadDepthMm;
  let spiralHeadroomM: number | null = null;

  if (spec.kind === "straight") {
    const treads = Math.max(1, riserCount - 1);
    addFlight(`${spec.id}-f1`, 0, 0, 0, treads, 0);
    totalRunM = round2(treads * bM);
    footprintAreaM2 = round2(widthM * totalRunM);
    localFootprint = [
      { x: -widthM / 2, z: 0 },
      { x: widthM / 2, z: 0 },
      { x: widthM / 2, z: totalRunM },
      { x: -widthM / 2, z: totalRunM },
    ];
  } else if (spec.kind === "l_shaped") {
    const f1Risers = clamp(Math.round(riserCount * splitRatio), 2, riserCount - 2);
    const f1Treads = Math.max(1, f1Risers - 1);
    const f2Risers = riserCount - f1Risers;
    const f2Treads = Math.max(1, f2Risers - 1);

    const run1 = f1Treads * bM;
    const run2 = f2Treads * bM;
    const landingY = f1Risers * hM;

    addFlight(`${spec.id}-f1`, 0, 0, 0, f1Treads, 0);
    // Corner landing centered at (0, landingY, run1 + landingDepthM/2)
    const landCz = run1 + landingDepthM / 2;
    addBox(`${spec.id}-land`, "landing", 0, landingY - 0.06, landCz, widthM, 0.12, landingDepthM, 0, pal.tread);
    const wpLand = transformLocalPt(0, landCz, spec.origin, rad);
    landingInfo = { cx: wpLand.x, cy: round3(landingY), cz: wpLand.z, w: round2(widthM), d: round2(landingDepthM) };

    // Second flight turns 90° left (-PI/2) or right (+PI/2)
    const dir2 = turnSign > 0 ? Math.PI / 2 : -Math.PI / 2;
    const f2StartX = turnSign * (widthM / 2);
    addFlight(`${spec.id}-f2`, f2StartX, landingY, landCz, f2Treads, dir2);

    totalRunM = round2(run1 + landingDepthM + run2);
    footprintAreaM2 = round2(widthM * run1 + widthM * landingDepthM + widthM * run2);

    const hw = widthM / 2;
    const zEnd = run1 + landingDepthM;
    if (turnSign > 0) {
      localFootprint = [
        { x: -hw, z: 0 },
        { x: hw, z: 0 },
        { x: hw, z: run1 },
        { x: hw + run2, z: run1 },
        { x: hw + run2, z: zEnd },
        { x: -hw, z: zEnd },
      ];
    } else {
      localFootprint = [
        { x: -hw, z: 0 },
        { x: hw, z: 0 },
        { x: hw, z: zEnd },
        { x: -hw - run2, z: zEnd },
        { x: -hw - run2, z: run1 },
        { x: -hw, z: run1 },
      ];
    }
  } else if (spec.kind === "spiral") {
    // Spiral staircase: radial steps winding around a central steel/oak core column
    const treads = Math.max(6, riserCount - 1);
    const innerR = clamp(spec.innerRadiusM ?? 0.12, 0.08, 0.35);
    const outerR = clamp(spec.outerRadiusM ?? innerR + widthM, innerR + 0.65, 2.2);
    const treadLen = outerR - innerR;
    const midR = (innerR + outerR) / 2;
    const totalSweepDeg = clamp(spec.totalSweepDeg ?? 360, 180, 540);
    const totalSweepRad = (totalSweepDeg * Math.PI) / 180;
    const dTheta = totalSweepRad / treads;

    // Walk-line at 2/3 outer radius per residential spiral-stair Blondel convention
    const walkLineR = (outerR * 2) / 3;
    effectiveTreadDepthMm = round1(walkLineR * dTheta * 1000);

    // Central structural column (steel/oak core)
    const colDia = round3(innerR * 2);
    const colH = round3(riseM + (spec.hasHandrail ? railH : 0));
    addBox(`${spec.id}-core`, "post", 0, colH / 2, 0, colDia, colH, colDia, 0, pal.stringer);

    let prevPost: { x: number; y: number; z: number } | null = null;
    for (let i = 0; i < treads; i++) {
      const theta = turnSign * ((i + 0.5) * dTheta);
      const topY = (i + 1) * hM;
      const cx = Math.cos(theta) * midR;
      const cz = Math.sin(theta) * midR;
      const chordW = Math.max(0.18, midR * dTheta * 1.18);
      // Local +X is radial length, local +Z is tangential chord; rotate by -theta around Y
      addBox(`${spec.id}-sp-t-${i}`, "tread", cx, topY - treadThick / 2, cz, treadLen, treadThick, chordW, -theta, pal.tread);

      if (spec.hasHandrail) {
        const postR = outerR - 0.03;
        const px = Math.cos(theta) * postR;
        const pz = Math.sin(theta) * postR;
        const postTopY = topY + railH;
        addBox(`${spec.id}-sp-p-${i}`, "post", px, topY + railH / 2, pz, 0.034, railH, 0.034, -theta, pal.rail);
        if (prevPost) {
          const segLen = Math.hypot(px - prevPost.x, pz - prevPost.z);
          const segHeading = Math.atan2(px - prevPost.x, pz - prevPost.z);
          addBox(
            `${spec.id}-sp-rail-${i}`,
            "handrail",
            (px + prevPost.x) / 2,
            (postTopY + prevPost.y) / 2,
            (pz + prevPost.z) / 2,
            0.04,
            0.045,
            Math.max(0.12, segLen + 0.03),
            segHeading,
            pal.rail,
          );
        }
        prevPost = { x: px, y: postTopY, z: pz };
      }
    }

    // 2D circular/16-gon footprint polygon around local (0, 0)
    const segs = 16;
    localFootprint = Array.from({ length: segs }, (_, idx) => {
      const a = (idx / segs) * Math.PI * 2;
      return { x: round3(Math.cos(a) * outerR), z: round3(Math.sin(a) * outerR) };
    });

    totalRunM = round2(walkLineR * totalSweepRad);
    footprintAreaM2 = round2(Math.PI * outerR * outerR);

    // Spiral headroom: vertical clearance between overlapping turns (360° revolution) and ceiling opening
    const stepsPerRev = Math.max(1, (360 / totalSweepDeg) * treads);
    const turnHeadroom = stepsPerRev * hM - treadThick;
    spiralHeadroomM = round2(Math.max(1.4, Math.min(clearCeilingM - 2 * hM, turnHeadroom)));
  } else {
    // u_shaped (180° switchback with 120mm stairwell gap)
    const gapM = 0.12;
    const f1Risers = clamp(Math.round(riserCount * splitRatio), 2, riserCount - 2);
    const f1Treads = Math.max(1, f1Risers - 1);
    const f2Risers = riserCount - f1Risers;
    const f2Treads = Math.max(1, f2Risers - 1);

    const run1 = f1Treads * bM;
    const run2 = f2Treads * bM;
    const landingY = f1Risers * hM;
    const totalUWidth = widthM * 2 + gapM;

    addFlight(`${spec.id}-f1`, 0, 0, 0, f1Treads, 0);

    const landCx = turnSign * ((widthM + gapM) / 2);
    const landCz = run1 + landingDepthM / 2;
    addBox(`${spec.id}-land`, "landing", landCx, landingY - 0.06, landCz, totalUWidth, 0.12, landingDepthM, 0, pal.tread);
    const wpLand = transformLocalPt(landCx, landCz, spec.origin, rad);
    landingInfo = { cx: wpLand.x, cy: round3(landingY), cz: wpLand.z, w: round2(totalUWidth), d: round2(landingDepthM) };

    // Return flight goes along -Z (dir = PI)
    const f2StartX = turnSign * (widthM + gapM);
    addFlight(`${spec.id}-f2`, f2StartX, landingY, run1, f2Treads, Math.PI);

    const maxRun = Math.max(run1, run2);
    totalRunM = round2(run1 + landingDepthM + run2);
    footprintAreaM2 = round2(totalUWidth * (maxRun + landingDepthM));

    const xMin = turnSign > 0 ? -widthM / 2 : -widthM / 2 - widthM - gapM;
    const xMax = turnSign > 0 ? widthM / 2 + widthM + gapM : widthM / 2;
    localFootprint = [
      { x: xMin, z: Math.min(0, run1 - run2) },
      { x: xMax, z: Math.min(0, run1 - run2) },
      { x: xMax, z: run1 + landingDepthM },
      { x: xMin, z: run1 + landingDepthM },
    ];
  }

  const footprintPolygon = localFootprint.map((p) => transformLocalPt(p.x, p.z, spec.origin, rad));
  const xs = footprintPolygon.map((p) => p.x);
  const zs = footprintPolygon.map((p) => p.z);
  const boundingBox = {
    minX: round3(Math.min(...xs)),
    maxX: round3(Math.max(...xs)),
    minZ: round3(Math.min(...zs)),
    maxZ: round3(Math.max(...zs)),
  };

  // Headroom under upper floor slab opening:
  // Standard residential stairwell opens above step #3 (or #2 for tight low ceilings), so worst-case clearance
  // before entering the opening is clearCeilingM - 2 * hM (when ceiling is very low or riser very tall, drops below 2.0m).
  const headroomM = spiralHeadroomM ?? round2(Math.max(1.4, clearCeilingM - 2 * hM));

  const validation = validateStairSpec({
    spec: { ...spec, widthM, floorToFloorM: riseM },
    riserCount,
    riserHeightMm,
    treadDepthMm: effectiveTreadDepthMm,
    headroomM,
    household: opts.household,
  });

  return {
    spec: { ...spec, widthM, floorToFloorM: riseM, targetRiserMm, treadDepthMm: effectiveTreadDepthMm, slabThicknessM: slabM, landingDepthM, turnDirection: spec.turnDirection ?? "right", splitRatio },
    riserCount,
    riserHeightMm: round1(riserHeightMm),
    treadDepthMm: round1(effectiveTreadDepthMm),
    totalRunM,
    footprintAreaM2,
    footprintPolygon,
    boundingBox,
    ...(landingInfo ? { landing: landingInfo } : {}),
    boxes,
    validation,
  };
}
