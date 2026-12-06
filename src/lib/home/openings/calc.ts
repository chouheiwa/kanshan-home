// Stage 8: Deterministic parametric mullion/sash division, glass & profile takeoff,
// anti-pitfall balcony enclosure cost engine & vendor quote auditor.
import { tr } from "../electric/labels";
import { findMarket } from "../markets";
import type { I18n } from "../types";
import { isDoorKind, isInteriorDoorKind } from "./presets";
import type {
  BalconyEnclosureQuoteAudit,
  BalconyQuoteVerdict,
  GlassSpec,
  MullionCell,
  OpeningBreakdown,
  OpeningComplianceNote,
  OpeningConfig,
  OpeningHardwareKind,
  OpeningHardwareLine,
  OpeningsBom,
  OpeningsSettings,
  ProfileSeries,
} from "./types";

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Base per-m² profile + standard glazing price (CNY/m², reference Foshan/China factory-direct). */
export const PROFILE_BASE_CNY_M2: Record<ProfileSeries, number> = {
  al_70: 580,
  al_80: 680,
  al_108: 820,
  slim_16: 620,
};

/** Frame visual width (mm) used for glass net area deduction. */
const PROFILE_FRAME_FACE_MM: Record<ProfileSeries, number> = {
  al_70: 55,
  al_80: 62,
  al_108: 72,
  slim_16: 22,
};

/** Glass upgrade surcharge over standard double clear (CNY/m²). */
export const GLASS_UPGRADE_CNY_M2: Record<GlassSpec, number> = {
  double_clear: 0,
  double_lowe: 110,
  triple_lowe: 240,
  laminated_soundproof: 260,
  fluted_tempered: 140,
};

/** Opening-sash surcharge (开启扇加价, CNY per operable casement sash) — classic vendor add-on! */
export const OPENING_SASH_SURCHARGE_CNY: Record<ProfileSeries, number> = {
  al_70: 480,
  al_80: 580,
  al_108: 680,
  slim_16: 0,
};

const CORNER_POST_CNY_PER_M = 380;
const SCREEN_MESH_CNY_PER_SASH = 180;
const SEALANT_TUBE_CNY = 55;
const HANDLE_CNY = 120;
const MULTIPOINT_LOCK_CNY = 160;
const HINGE_PAIR_CNY = 110;
const FOLDING_TRACK_CNY_PER_M = 280;
const SLIDING_ROLLER_CNY = 95;
const BAY_SILL_STONE_CNY_M2 = 480;
const MAGNETIC_LOCK_CNY = 260;
const HYDRAULIC_HINGE_CNY = 280;
const DOOR_CASING_CNY = 380;
const TOP_HANGING_RAIL_CNY_PER_M = 420;

const HARDWARE_LABELS: Record<OpeningHardwareKind, I18n> = {
  handle: tr("Heavy-duty sash handle", "执手把手（标配进口级）", "執手把手（標配進口級）", "窓ハンドル"),
  multipoint_lock: tr("Multi-point espagnolette lock", "多点锁传动器", "多點鎖傳動器", "マルチポイントロック"),
  hinge_pair: tr("304 stainless friction hinge pair", "304 不锈钢承重铰链（副）", "304 不鏽鋼承重鉸鏈（副）", "304ステンレス丁番（組）"),
  screen_mesh: tr("304 HD diamond screen sash", "304 高透金刚网纱扇", "304 高透金剛網紗扇", "304高透過ステンレス網戸"),
  folding_track: tr("Heavy-duty folding rail & carriers (m)", "折叠门承重上下轨道（米）", "摺疊門承重上下軌道（米）", "折れ戸レール・吊り車（m）"),
  sliding_roller: tr("Silent stainless sliding roller set", "静音不锈钢滑轮组", "靜音不鏽鋼滑輪組", "静音ステンレス戸車セット"),
  corner_post: tr("Structural 90°/135° corner post (m)", "转角加强立柱（米）", "轉角加強立柱（米）", "コーナー補強支柱（m）"),
  sealant_tube: tr("Neutral weatherproof structural silicone", "中性耐候结构防水密封胶（支）", "中性耐候結構防水密封膠（支）", "耐候性変成シリコーンシーラント（本）"),
  bay_sill_stone: tr("Bay window quartz/marble sill (m²)", "飘窗石英/大理石台面（㎡）", "飄窗石英/雲石枱面（㎡）", "出窓石材カウンター（㎡）"),
  magnetic_lock: tr("Silent magnetic mortise lock set", "磁吸静音门锁套件（套）", "磁吸靜音門鎖套件（套）", "マグネット静音ドアロック"),
  hydraulic_hinge: tr("Concealed 3D hydraulic self-closing hinge", "三维暗藏液压合页（只）", "三維暗藏液壓合頁（隻）", "隠し3D油圧クローザー丁番"),
  door_casing: tr("Minimalist matched door casing set", "极简同色门套线（套）", "極簡同色門套線（套）", "スリムドア枠セット"),
  top_hanging_rail: tr("Floor-free heavy-duty top hanging rail (m)", "无地轨承重吊轨 + 阻尼器（米）", "無地軌承重吊軌 + 阻尼器（米）", "上吊りソフトクローズレール（m）"),
};

/**
 * Deterministic mullion/sash grid division.
 * Places operable sashes symmetrically on outer bays (standard ventilation ergonomics)
 * and optionally adds a lower safety transom when `transomRow` is enabled.
 */
export function computeMullionCells(cfg: OpeningConfig): MullionCell[] {
  const cols = Math.max(1, Math.round(cfg.mullionCols));
  const frameMm = PROFILE_FRAME_FACE_MM[cfg.profile];
  const innerW = Math.max(200, cfg.widthMm - frameMm * 2);
  const innerH = Math.max(200, cfg.heightMm - frameMm * 2);
  const colW = innerW / cols;

  // Decide which columns have operable sashes (outer columns first for balanced cross-ventilation)
  const operableCols = new Set<number>();
  const sashTarget =
    cfg.sashMode === "fixed_floor_glass" && !isDoorKind(cfg.kind)
      ? 0
      : Math.min(cols, Math.max(0, Math.round(cfg.openingSashes)));
  if (isDoorKind(cfg.kind) || cfg.kind === "sliding_window") {
    for (let c = 0; c < sashTarget; c++) operableCols.add(c);
  } else {
    let left = 0;
    let right = cols - 1;
    let takeLeft = true;
    while (operableCols.size < sashTarget && left <= right) {
      if (takeLeft) operableCols.add(left++);
      else operableCols.add(right--);
      takeLeft = !takeLeft;
    }
  }

  const effectiveTransomPos: "none" | "top" | "bottom" | "both" =
    isDoorKind(cfg.kind) || innerH < 900
      ? "none"
      : cfg.transomPosition
        ? cfg.transomPosition
        : cfg.transomRow
          ? "bottom"
          : "none";
  const hasTopTransom = effectiveTransomPos === "top" || effectiveTransomPos === "both";
  const hasBottomTransom = effectiveTransomPos === "bottom" || effectiveTransomPos === "both";
  const topTransomH = hasTopTransom ? Math.round(Math.min(440, Math.max(280, innerH * 0.24))) : 0;
  const bottomTransomH = hasBottomTransom ? Math.round(Math.min(480, Math.max(320, innerH * (hasTopTransom ? 0.24 : 0.28)))) : 0;
  const mainH = Math.max(260, innerH - topTransomH - bottomTransomH);

  const cells: MullionCell[] = [];
  for (let c = 0; c < cols; c++) {
    const xMm = Math.round(frameMm + c * colW);
    const cellW = Math.round(colW);
    const isOp = operableCols.has(c);

    let cursorY = frameMm;
    let rowIdx = 0;

    // Optional upper fixed vent transom row
    if (hasTopTransom) {
      const tPaneW = Math.max(120, cellW - frameMm * 0.6);
      const tPaneH = Math.max(100, topTransomH - frameMm * 0.6);
      cells.push({
        col: c,
        row: rowIdx++,
        xMm,
        yMm: Math.round(cursorY),
        widthMm: cellW,
        heightMm: topTransomH,
        paneAreaM2: round2((tPaneW * tPaneH) / 1_000_000),
        operable: false,
        hasScreen: false,
        glass: cfg.glass,
        isTransom: true,
      });
      cursorY += topTransomH;
    }

    // Main row
    const paneW = Math.max(120, cellW - (isOp ? frameMm * 1.4 : frameMm * 0.6));
    const paneH = Math.max(120, mainH - (isOp ? frameMm * 1.4 : frameMm * 0.6));
    cells.push({
      col: c,
      row: rowIdx++,
      xMm,
      yMm: Math.round(cursorY),
      widthMm: cellW,
      heightMm: Math.round(mainH),
      paneAreaM2: round2((paneW * paneH) / 1_000_000),
      operable: isOp,
      hasScreen: isOp && cfg.hasScreenMesh,
      glass: cfg.glass,
      isTransom: false,
    });
    cursorY += mainH;

    // Optional lower safety transom row (fixed laminated/tempered glass)
    if (hasBottomTransom) {
      const tPaneW = Math.max(120, cellW - frameMm * 0.6);
      const tPaneH = Math.max(100, bottomTransomH - frameMm * 0.6);
      cells.push({
        col: c,
        row: rowIdx++,
        xMm,
        yMm: Math.round(cursorY),
        widthMm: cellW,
        heightMm: bottomTransomH,
        paneAreaM2: round2((tPaneW * tPaneH) / 1_000_000),
        operable: false,
        hasScreen: false,
        glass: cfg.glass,
        isTransom: true,
      });
    }
  }

  return cells;
}

/** Calculate deterministic BOM, area, hardware, hidden-fee breakdown & safety notes for one opening. */
export function calculateOpening(cfg: OpeningConfig, marketCode = "SG"): OpeningBreakdown {
  const market = findMarket(marketCode);
  const wM = cfg.widthMm / 1000;
  const hM = cfg.heightMm / 1000;
  const grossAreaM2 = round2(wM * hM);
  // Window vendors almost universally bill a minimum 1.5 m² per window / 2.0 m² per door leaf set
  const minBillM2 = isDoorKind(cfg.kind) ? 2.0 : 1.5;
  const billedAreaM2 = round2(Math.max(grossAreaM2, minBillM2));

  const cells = computeMullionCells(cfg);
  const glassAreaM2 = round2(cells.reduce((s, c) => s + c.paneAreaM2, 0));
  const maxSinglePaneAreaM2 = round2(Math.max(0, ...cells.map((c) => c.paneAreaM2)));
  const maxCellDimM = Math.max(0, ...cells.map((c) => Math.max(c.widthMm, c.heightMm) / 1000));

  // Perimeter + internal vertical mullions + transom + sash sub-frames
  const perimeterM = 2 * (wM + hM);
  const internalMullionsM = Math.max(0, cfg.mullionCols - 1) * hM;
  const transomM = cfg.transomRow && !isDoorKind(cfg.kind) ? wM : 0;
  const sashFrameM = cells
    .filter((c) => c.operable)
    .reduce((s, c) => s + (2 * (c.widthMm + c.heightMm)) / 1000, 0);
  const profileLengthM = round2(perimeterM + internalMullionsM + transomM + sashFrameM);

  // Bay window stone sill area (includes 30mm ear overhang on both sides)
  const baySillAreaM2 =
    cfg.kind === "bay_window"
      ? round2(((cfg.widthMm + 60) * (cfg.bayDepthMm ?? 600)) / 1_000_000)
      : 0;

  // Determine crane hoisting necessity (high floor + oversized single glass pane or wide balcony frame)
  const autoCrane =
    cfg.floorLevel >= 6 &&
    (maxSinglePaneAreaM2 >= 2.0 ||
      maxCellDimM >= 2.0 ||
      (cfg.kind === "balcony_enclosure" && cfg.widthMm >= 3200 && maxSinglePaneAreaM2 >= 1.5));
  const craneRequired = cfg.needsCrane === true || (cfg.needsCrane !== false && autoCrane);

  // Hardware lines
  const hardware: OpeningHardwareLine[] = [];
  const pushHw = (kind: OpeningHardwareKind, qty: number, unitCny: number) => {
    if (qty <= 0) return;
    const roundedQty = Math.round(qty * 10) / 10;
    hardware.push({
      kind,
      label: HARDWARE_LABELS[kind],
      qty: roundedQty,
      unitCny,
      totalCny: Math.round(roundedQty * unitCny),
    });
  };

  const operableCount = cells.filter((c) => c.operable).length;
  const isCasementType = cfg.kind === "casement_window" || cfg.kind === "bay_window" || cfg.kind === "balcony_enclosure";

  if (isCasementType && operableCount > 0) {
    pushHw("handle", operableCount, HANDLE_CNY);
    pushHw("multipoint_lock", operableCount, MULTIPOINT_LOCK_CNY);
    pushHw("hinge_pair", operableCount, HINGE_PAIR_CNY);
  } else if (cfg.kind === "solid_wood") {
    pushHw("magnetic_lock", 1, MAGNETIC_LOCK_CNY);
    pushHw("door_casing", 1, DOOR_CASING_CNY);
    pushHw("hinge_pair", 2, HINGE_PAIR_CNY);
  } else if (cfg.kind === "invisible") {
    pushHw("magnetic_lock", 1, MAGNETIC_LOCK_CNY + 60);
    pushHw("hydraulic_hinge", 2, HYDRAULIC_HINGE_CNY);
  } else if (cfg.kind === "pocket_sliding") {
    pushHw("top_hanging_rail", round1(wM), TOP_HANGING_RAIL_CNY_PER_M);
    pushHw("sliding_roller", Math.max(2, operableCount * 2), SLIDING_ROLLER_CNY);
    pushHw("handle", Math.max(1, operableCount), HANDLE_CNY);
  } else if (cfg.kind === "folding_door") {
    pushHw("folding_track", round1(wM), FOLDING_TRACK_CNY_PER_M);
    pushHw("handle", Math.max(1, Math.ceil(operableCount / 2)), HANDLE_CNY);
    pushHw("hinge_pair", Math.max(2, operableCount), HINGE_PAIR_CNY);
  } else if (cfg.kind === "sliding_door" || cfg.kind === "fluted_glass_door" || cfg.kind === "sliding_window") {
    pushHw("sliding_roller", Math.max(2, operableCount * 2), SLIDING_ROLLER_CNY);
    pushHw("handle", Math.max(1, operableCount), Math.round(HANDLE_CNY * 0.7));
  }

  if (cfg.hasScreenMesh && !isDoorKind(cfg.kind) && operableCount > 0) {
    pushHw("screen_mesh", operableCount, SCREEN_MESH_CNY_PER_SASH);
  }

  const cornerPostM = cfg.cornerPosts > 0 ? round1(cfg.cornerPosts * Math.max(1.0, hM)) : 0;
  if (cornerPostM > 0) {
    pushHw("corner_post", cornerPostM, CORNER_POST_CNY_PER_M);
  }

  const sealantTubes = cfg.waterproofSealant !== false ? Math.max(2, Math.ceil(perimeterM / 3.2)) : 0;
  if (sealantTubes > 0) {
    pushHw("sealant_tube", sealantTubes, SEALANT_TUBE_CNY);
  }

  if (baySillAreaM2 > 0) {
    pushHw("bay_sill_stone", baySillAreaM2, BAY_SILL_STONE_CNY_M2);
  }

  // Cost breakdown separating headline base area vs hidden add-ons
  const baseUnitRateCny =
    cfg.kind === "invisible"
      ? 1480
      : cfg.kind === "solid_wood"
        ? 1080
        : cfg.kind === "pocket_sliding"
          ? 760
          : PROFILE_BASE_CNY_M2[cfg.profile];
  const baseAreaCny = Math.round(billedAreaM2 * baseUnitRateCny);

  // Opening-sash surcharge (开启扇加价): casement/bay/balcony charge per operable sash; sliding/folding have track/roller hardware instead
  const sashUnitSurcharge = isCasementType ? OPENING_SASH_SURCHARGE_CNY[cfg.profile] : 0;
  const openingSashSurchargeCny = Math.round(operableCount * sashUnitSurcharge);

  const glassUpgradeCny =
    cfg.kind === "solid_wood" || cfg.kind === "invisible"
      ? 0
      : Math.round(billedAreaM2 * GLASS_UPGRADE_CNY_M2[cfg.glass]);
  const cornerPostCny = hardware.filter((h) => h.kind === "corner_post").reduce((s, h) => s + h.totalCny, 0);
  const screenMeshCny = hardware.filter((h) => h.kind === "screen_mesh").reduce((s, h) => s + h.totalCny, 0);

  const craneFeeCny = craneRequired ? (cfg.floorLevel >= 18 ? 2000 : cfg.floorLevel >= 10 ? 1500 : 1000) : 0;
  const removalFeeCny = cfg.removeOldWindow ? Math.round(Math.max(450, grossAreaM2 * 95)) : 0;
  const craneAndRemovalCny = craneFeeCny + removalFeeCny;

  const waterproofAndHardwareCny = hardware
    .filter((h) => h.kind !== "corner_post" && h.kind !== "screen_mesh")
    .reduce((s, h) => s + h.totalCny, 0);

  const totalCny =
    baseAreaCny +
    openingSashSurchargeCny +
    glassUpgradeCny +
    cornerPostCny +
    screenMeshCny +
    craneAndRemovalCny +
    waterproofAndHardwareCny;

  const effectiveUnitCnyPerM2 = grossAreaM2 > 0 ? Math.round(totalCny / grossAreaM2) : totalCny;
  const hiddenAddonsPct = totalCny > 0 ? round1(((totalCny - baseAreaCny) / totalCny) * 100) : 0;

  // Deterministic structural & safety compliance notes
  const complianceNotes: OpeningComplianceNote[] = [];

  if (maxSinglePaneAreaM2 > 2.5) {
    complianceNotes.push({
      id: `${cfg.id}-pane-thick`,
      level: "risk",
      message: tr(
        `Largest single glass pane is ${maxSinglePaneAreaM2} m² (> 2.5 m²): upgrade to 6mm+6mm or 8mm thickened 3C tempered glass and verify elevator / crane access.`,
        `单块最大玻璃面积 ${maxSinglePaneAreaM2} ㎡（超过 2.5 ㎡）：必须升级 6mm/8mm 加厚 3C 钢化玻璃，并提前确认电梯或高空吊装方案。`,
        `單塊最大玻璃面積 ${maxSinglePaneAreaM2} ㎡（超過 2.5 ㎡）：必須升級 6mm/8mm 加厚 3C 鋼化玻璃，並提前確認電梯或高空吊裝方案。`,
        `最大ガラス単板面積が ${maxSinglePaneAreaM2} ㎡（2.5㎡超）です。6mm/8mm厚の強化ガラスへアップグレードし、搬入経路・クレーン要否を確認してください。`,
      ),
    });
  } else if (maxSinglePaneAreaM2 > 1.5) {
    complianceNotes.push({
      id: `${cfg.id}-pane-3c`,
      level: "warn",
      message: tr(
        `Single glass pane is ${maxSinglePaneAreaM2} m² (> 1.5 m²): 3C-certified tempered safety glass is mandatory (check etched 3C mark on delivery).`,
        `单块玻璃面积 ${maxSinglePaneAreaM2} ㎡（超过 1.5 ㎡）：按建筑安全玻璃规定必须使用带 3C 钢印的钢化玻璃，进场验收务必核对钢印。`,
        `單塊玻璃面積 ${maxSinglePaneAreaM2} ㎡（超過 1.5 ㎡）：按安全玻璃規定必須使用帶 3C 鋼印嘅鋼化玻璃，入場驗收務必核對鋼印。`,
        `単板ガラス面積が ${maxSinglePaneAreaM2} ㎡（1.5㎡超）です。安全強化ガラス（認証刻印付き）が必須です。`,
      ),
    });
  }

  if (cfg.floorLevel >= 12 && (cfg.profile === "al_70" || cfg.kind === "sliding_window")) {
    complianceNotes.push({
      id: `${cfg.id}-wind-load`,
      level: "risk",
      message: tr(
        `Floor ${cfg.floorLevel} high wind-load zone: upgrade from ${cfg.profile === "al_70" ? "70 series" : "sliding window"} to 108/80 thermally-broken casement (≥ 1.8mm wall thickness) with anti-fall safety ropes.`,
        `${cfg.floorLevel} 层高空强风压区：不建议用 70 系列或推拉窗，建议升级 108/80 断桥铝平开窗（型材壁厚 ≥ 1.8mm，符合国标 GB/T 8478）并加装防坠绳。`,
        `${cfg.floorLevel} 樓高空強風壓區：唔建議用 70 系列或推拉窗，建議升級 108/80 斷橋鋁平開窗（型材壁厚 ≥ 1.8mm）並加裝防墜繩。`,
        `${cfg.floorLevel}階の高風圧帯です。108/80シリーズ断熱開き窓（肉厚1.8mm以上）と落下防止ワイヤーの採用を推奨します。`,
      ),
    });
  }

  if (!isDoorKind(cfg.kind) && cfg.sillHeightMm < 900 && !cfg.transomRow) {
    complianceNotes.push({
      id: `${cfg.id}-low-sill`,
      level: "warn",
      message: tr(
        `Low window sill (${cfg.sillHeightMm} mm < 900 mm): add a fixed lower safety transom or ≥ 900 mm guardrail & child-safety window restrictors.`,
        `窗台高度仅 ${cfg.sillHeightMm} mm（低于 900 mm 安全线）：建议开启下部安全防护横挺或保留 ≥ 900 mm 护栏，并加装儿童限位器。`,
        `窗台高度得 ${cfg.sillHeightMm} mm（低於 900 mm 安全線）：建議開啟下部安全防護橫挺或保留 ≥ 900 mm 護欄，並加裝兒童限位器。`,
        `窓台高さが ${cfg.sillHeightMm} mm（900mm未満）です。下部固定欄間または900mm以上の手すり・チャイルドロックを設置してください。`,
      ),
    });
  }

  if (craneRequired) {
    complianceNotes.push({
      id: `${cfg.id}-crane`,
      level: "info",
      message: tr(
        `Floor ${cfg.floorLevel} hoisting flagged (¥${craneFeeCny}): verify elevator diagonal clearance before ordering oversized glass to avoid surprise crane surcharges.`,
        `已计入 ${cfg.floorLevel} 层高空吊装费约 ¥${craneFeeCny}：下单前请先量电梯门对角线，避免送货当天被临时加收高额吊装费。`,
        `已計入 ${cfg.floorLevel} 樓高空吊裝費約 ¥${craneFeeCny}：落單前請先度電梯門對角線，避免送貨當日被臨時加收高額吊裝費。`,
        `${cfg.floorLevel}階への揚重費（約¥${craneFeeCny}）を計上済みです。大型ガラスは事前にエレベーター対角寸法を確認してください。`,
      ),
    });
  }

  if (market?.humid && !isDoorKind(cfg.kind)) {
    complianceNotes.push({
      id: `${cfg.id}-humid-drain`,
      level: "info",
      message: tr(
        `${market.name.en} humid/monsoon climate: specify concealed multi-point drainage weep holes, EPDM gaskets & neutral anti-mold silicone.`,
        `${market.name["zh-Hans"]}多雨潮湿气候：务必在合同注明隐藏式排水孔、三元乙丙（EPDM）密封胶条及室外耐候中性防水胶。`,
        `${market.name["zh-Hant"]}多雨潮濕氣候：務必喺合約註明隱藏式排水孔、EPDM 密封膠條及室外耐候中性防水膠。`,
        `${market.name.ja}の高温多湿気候向け：排水水抜き穴・EPDMガスケット・防カビ中性シーリングを仕様書に明記してください。`,
      ),
    });
  }

  if (hiddenAddonsPct >= 30) {
    complianceNotes.push({
      id: `${cfg.id}-addon-gap`,
      level: "warn",
      message: tr(
        `Anti-pitfall alert: base frame is ¥${baseUnitRateCny}/m², but opening sashes, glass upgrades, posts & hoisting raise the true all-in cost to ¥${effectiveUnitCnyPerM2}/m² (${hiddenAddonsPct}% add-ons).`,
        `防坑提醒：单看型材基础价 ¥${baseUnitRateCny}/㎡，但加上开启扇、玻璃升级、立柱、防水胶及吊装后，真实落地折合 ¥${effectiveUnitCnyPerM2}/㎡（增项占 ${hiddenAddonsPct}%）。`,
        `防坑提醒：單睇型材基礎價 ¥${baseUnitRateCny}/㎡，但加上開啟扇、玻璃升級、立柱、防水膠及吊裝後，真實落地折合 ¥${effectiveUnitCnyPerM2}/㎡（增項佔 ${hiddenAddonsPct}%）。`,
        `見積注意点：基本単価は ¥${baseUnitRateCny}/㎡ ですが、開き窓加算・ガラス・支柱・揚重費を含めた実質単価は ¥${effectiveUnitCnyPerM2}/㎡（付帯費 ${hiddenAddonsPct}%）です。`,
      ),
    });
  }

  return {
    config: cfg,
    grossAreaM2,
    billedAreaM2,
    glassAreaM2,
    profileLengthM,
    baySillAreaM2,
    cells,
    maxSinglePaneAreaM2,
    craneRequired,
    hardware,
    baseUnitRateCny,
    baseAreaCny,
    openingSashSurchargeCny,
    glassUpgradeCny,
    cornerPostCny,
    screenMeshCny,
    craneAndRemovalCny,
    waterproofAndHardwareCny,
    totalCny,
    effectiveUnitCnyPerM2,
    hiddenAddonsPct,
    complianceNotes,
  };
}

/** Aggregate whole-home Openings BOM across all configured openings. */
export function buildOpeningsBom(settings: OpeningsSettings | undefined, marketCode = "SG"): OpeningsBom {
  const market = findMarket(marketCode);
  const currency = market?.currency ?? "CNY";
  const perCny = market?.perCny ?? 1;
  const list = settings?.items ?? [];
  const items = list.map((cfg) => calculateOpening(cfg, marketCode));

  const hwMap = new Map<OpeningHardwareKind, OpeningHardwareLine>();
  for (const item of items) {
    for (const h of item.hardware) {
      const prev = hwMap.get(h.kind);
      if (prev) {
        prev.qty = round1(prev.qty + h.qty);
        prev.totalCny += h.totalCny;
      } else {
        hwMap.set(h.kind, { ...h });
      }
    }
  }

  const totalGrossAreaM2 = round2(items.reduce((s, x) => s + x.grossAreaM2, 0));
  const interiorDoorItems = items.filter((x) => isInteriorDoorKind(x.config.kind));
  const totalInteriorDoors = interiorDoorItems.length;
  const interiorDoorCny = interiorDoorItems.reduce((s, x) => s + x.totalCny, 0);
  const windowEnclosureAreaM2 = round2(
    items.filter((x) => !isDoorKind(x.config.kind)).reduce((s, x) => s + x.grossAreaM2, 0),
  );
  const totalBilledAreaM2 = round2(items.reduce((s, x) => s + x.billedAreaM2, 0));
  const totalGlassAreaM2 = round2(items.reduce((s, x) => s + x.glassAreaM2, 0));
  const totalProfileLengthM = round2(items.reduce((s, x) => s + x.profileLengthM, 0));
  const totalOpeningSashes = items.reduce((s, x) => s + x.cells.filter((c) => c.operable).length, 0);
  const totalCornerPosts = items.reduce((s, x) => s + x.config.cornerPosts, 0);

  const baseAreaCny = items.reduce((s, x) => s + x.baseAreaCny, 0);
  const openingSashSurchargeCny = items.reduce((s, x) => s + x.openingSashSurchargeCny, 0);
  const glassUpgradeCny = items.reduce((s, x) => s + x.glassUpgradeCny, 0);
  const cornerPostCny = items.reduce((s, x) => s + x.cornerPostCny, 0);
  const screenMeshCny = items.reduce((s, x) => s + x.screenMeshCny, 0);
  const craneAndRemovalCny = items.reduce((s, x) => s + x.craneAndRemovalCny, 0);
  const waterproofAndHardwareCny = items.reduce((s, x) => s + x.waterproofAndHardwareCny, 0);
  const totalCny = items.reduce((s, x) => s + x.totalCny, 0);
  const totalLocal = Math.round(totalCny * perCny);
  const effectiveUnitCnyPerM2 = totalGrossAreaM2 > 0 ? Math.round(totalCny / totalGrossAreaM2) : 0;
  const hiddenAddonsPct = totalCny > 0 ? round1(((totalCny - baseAreaCny) / totalCny) * 100) : 0;

  const complianceNotes = items.flatMap((x) => x.complianceNotes);
  const pitfallAlerts: I18n[] = [];

  if (openingSashSurchargeCny > 0) {
    pitfallAlerts.push(
      tr(
        `Opening-sash surcharges add ¥${openingSashSurchargeCny.toLocaleString("en")} across ${totalOpeningSashes} operable sashes — confirm in writing whether the vendor's per-m² rate includes hardware & sashes.`,
        `开启扇加价合计 ¥${openingSashSurchargeCny.toLocaleString("en")}（共 ${totalOpeningSashes} 扇可开启）——签约前务必写清“全包价是否含开启扇与进口五金”，防低价切入翻倍增项。`,
        `開啟扇加價合計 ¥${openingSashSurchargeCny.toLocaleString("en")}（共 ${totalOpeningSashes} 扇可開啟）——簽約前務必寫清「全包價是否含開啟扇與五金」，防低價切入翻倍增項。`,
        `開き窓加算は合計 ¥${openingSashSurchargeCny.toLocaleString("en")}（${totalOpeningSashes}面）です。見積単価に金物・可動部加算が含まれるか書面で確認してください。`,
      ),
    );
  }
  if (cornerPostCny > 0) {
    pitfallAlerts.push(
      tr(
        `${totalCornerPosts} structural corner post(s) add ¥${cornerPostCny.toLocaleString("en")} — L/U-shaped balconies and bay windows are often charged extra per linear metre on site.`,
        `${totalCornerPosts} 根转角立柱合计 ¥${cornerPostCny.toLocaleString("en")}——L/U 型封阳台和飘窗常在复尺时单独按延米加收立柱和加强筋费。`,
        `${totalCornerPosts} 支轉角立柱合計 ¥${cornerPostCny.toLocaleString("en")}——L/U 型封露台和飄窗常喺覆尺時單獨按延米加收立柱同加強筋費。`,
        `コーナー支柱 ${totalCornerPosts} 本で ¥${cornerPostCny.toLocaleString("en")} が発生します。L字/U字バルコニーは現調後の追加請求に注意してください。`,
      ),
    );
  }
  if (craneAndRemovalCny > 0) {
    pitfallAlerts.push(
      tr(
        `High-floor hoisting & old-frame removal total ¥${craneAndRemovalCny.toLocaleString("en")} — lock down crane fees and debris haul-away before signing.`,
        `高空吊装与拆旧清运费合计 ¥${craneAndRemovalCny.toLocaleString("en")}——务必提前写明旧窗拆除、垃圾清运与大玻璃吊装责任归属。`,
        `高空吊裝與拆舊清運費合計 ¥${craneAndRemovalCny.toLocaleString("en")}——務必提前寫明舊窗拆除、垃圾清運與大玻璃吊裝責任歸屬。`,
        `高層階揚重・既存枠撤去費が計 ¥${craneAndRemovalCny.toLocaleString("en")} かかります。契約前に撤去処分費とクレーン費用の負担を確定させてください。`,
      ),
    );
  }

  return {
    market: market?.code ?? marketCode,
    currency,
    perCny,
    items,
    totalOpenings: items.length,
    totalInteriorDoors,
    interiorDoorCny,
    windowEnclosureAreaM2,
    totalGrossAreaM2,
    totalBilledAreaM2,
    totalGlassAreaM2,
    totalProfileLengthM,
    totalOpeningSashes,
    totalCornerPosts,
    hardwareSummary: [...hwMap.values()],
    baseAreaCny,
    openingSashSurchargeCny,
    glassUpgradeCny,
    cornerPostCny,
    screenMeshCny,
    craneAndRemovalCny,
    waterproofAndHardwareCny,
    totalCny,
    totalLocal,
    effectiveUnitCnyPerM2,
    hiddenAddonsPct,
    complianceNotes,
    pitfallAlerts,
  };
}

/**
 * Deterministic vendor quote auditor for balcony enclosures & whole-home window quotes.
 * Detects low-bait headline unit rates that hide opening-sash, corner-post, Low-E & hoisting add-ons,
 * as well as inflated showroom markups.
 */
export function auditBalconyQuote(
  bom: OpeningsBom,
  quotedTotalCny: number,
  quotedUnitRateCny?: number,
): BalconyEnclosureQuoteAudit {
  const bomTotal = Math.max(0, bom.totalCny);
  const quoted = Math.max(0, Math.round(quotedTotalCny));
  const deltaCny = quoted - bomTotal;
  const deltaPct = bomTotal > 0 ? round1((deltaCny / bomTotal) * 100) : 0;
  const addonsPool =
    bom.openingSashSurchargeCny +
    bom.glassUpgradeCny +
    bom.cornerPostCny +
    bom.screenMeshCny +
    bom.craneAndRemovalCny +
    bom.waterproofAndHardwareCny;

  const unitRateSuspicious =
    quotedUnitRateCny !== undefined &&
    quotedUnitRateCny > 0 &&
    bom.effectiveUnitCnyPerM2 > 0 &&
    quotedUnitRateCny < bom.effectiveUnitCnyPerM2 * 0.72;

  let verdict: BalconyQuoteVerdict = "fair";
  if (bomTotal > 0 && deltaPct <= -22) {
    verdict = unitRateSuspicious ? "low_bait" : "missing_addons";
  } else if (unitRateSuspicious && deltaPct < -10) {
    verdict = "low_bait";
  } else if (bomTotal > 0 && deltaPct >= 25) {
    verdict = "high_markup";
  }

  const suspectedHiddenAddonsCny =
    verdict === "low_bait" || verdict === "missing_addons"
      ? Math.max(0, Math.round(Math.min(addonsPool, bomTotal - quoted)))
      : 0;

  const redFlags: I18n[] = [];
  const explain: I18n[] = [];
  const negotiationQuestions: I18n[] = [];

  explain.push(
    tr(
      `Reference all-in BOM: ¥${bomTotal.toLocaleString("en")} for ${bom.totalGrossAreaM2} m² (effective ¥${bom.effectiveUnitCnyPerM2}/m², of which ¥${bom.baseAreaCny.toLocaleString("en")} is base profile and ¥${addonsPool.toLocaleString("en")} are sashes/glass/posts/hoisting/sealant).`,
      `参考全包算量：总面积 ${bom.totalGrossAreaM2} ㎡，全包参考价 ¥${bomTotal.toLocaleString("en")}（折合 ¥${bom.effectiveUnitCnyPerM2}/㎡，其中基础型材 ¥${bom.baseAreaCny.toLocaleString("en")}，开启扇/玻璃/立柱/吊装/防水胶等合计 ¥${addonsPool.toLocaleString("en")}）。`,
      `參考全包算量：總面積 ${bom.totalGrossAreaM2} ㎡，全包參考價 ¥${bomTotal.toLocaleString("en")}（折合 ¥${bom.effectiveUnitCnyPerM2}/㎡，其中基礎型材 ¥${bom.baseAreaCny.toLocaleString("en")}，開啟扇/玻璃/立柱/吊裝/防水膠等合計 ¥${addonsPool.toLocaleString("en")}）。`,
      `参考総額積算：総面積 ${bom.totalGrossAreaM2} ㎡ で ¥${bomTotal.toLocaleString("en")}（実質 ¥${bom.effectiveUnitCnyPerM2}/㎡。内訳：基本枠 ¥${bom.baseAreaCny.toLocaleString("en")}＋付帯・金物・ガラス・揚重等 ¥${addonsPool.toLocaleString("en")}）。`,
    ),
  );

  explain.push(
    tr(
      `Vendor quote: ¥${quoted.toLocaleString("en")} (${deltaCny >= 0 ? "+" : ""}${deltaPct}% vs all-in BOM${quotedUnitRateCny ? `; headline rate ¥${Math.round(quotedUnitRateCny)}/m²` : ""}).`,
      `商家报价：¥${quoted.toLocaleString("en")}（较全包参考价 ${deltaCny >= 0 ? "+" : ""}${deltaPct}%${quotedUnitRateCny ? `；口头单价 ¥${Math.round(quotedUnitRateCny)}/㎡` : ""}）。`,
      `商家報價：¥${quoted.toLocaleString("en")}（較全包參考價 ${deltaCny >= 0 ? "+" : ""}${deltaPct}%${quotedUnitRateCny ? `；口頭單價 ¥${Math.round(quotedUnitRateCny)}/㎡` : ""}）。`,
      `業者見積：¥${quoted.toLocaleString("en")}（参考比 ${deltaCny >= 0 ? "+" : ""}${deltaPct}%${quotedUnitRateCny ? `、提示単価 ¥${Math.round(quotedUnitRateCny)}/㎡` : ""}）。`,
    ),
  );

  if (verdict === "low_bait" || verdict === "missing_addons") {
    redFlags.push(
      tr(
        `Low-bait risk: quote is ${Math.abs(deltaPct)}% below all-in BOM. Likely omits ~¥${suspectedHiddenAddonsCny.toLocaleString("en")} of opening-sash surcharges, corner posts, Low-E glass, waterproof sealant or high-floor crane fees.`,
        `低价切入增项预警：报价低于全包参考价 ${Math.abs(deltaPct)}%，极可能漏报约 ¥${suspectedHiddenAddonsCny.toLocaleString("en")} 的开启扇加价、转角立柱、Low-E 玻璃、防水胶或高空吊装费。`,
        `低價切入增項預警：報價低於全包參考價 ${Math.abs(deltaPct)}%，極可能漏報約 ¥${suspectedHiddenAddonsCny.toLocaleString("en")} 嘅開啟扇加價、轉角立柱、Low-E 玻璃、防水膠或高空吊裝費。`,
        `安値後出し請求リスク：参考総額より ${Math.abs(deltaPct)}% 安く、約 ¥${suspectedHiddenAddonsCny.toLocaleString("en")} 相当の開き窓加算・支柱・Low-E・シーリング・揚重費が除外されている恐れがあります。`,
      ),
    );
  }
  if (unitRateSuspicious && quotedUnitRateCny !== undefined) {
    redFlags.push(
      tr(
        `Headline rate ¥${Math.round(quotedUnitRateCny)}/m² is far below the true all-in rate of ¥${bom.effectiveUnitCnyPerM2}/m² — typical "cheap per-m², double on add-ons" window pricing.`,
        `商家口头单价 ¥${Math.round(quotedUnitRateCny)}/㎡ 远低于真实落地单价 ¥${bom.effectiveUnitCnyPerM2}/㎡，属于典型的“低平米单价引流、五金开启扇翻倍增项”套路。`,
        `商家口頭單價 ¥${Math.round(quotedUnitRateCny)}/㎡ 遠低於真實落地單價 ¥${bom.effectiveUnitCnyPerM2}/㎡，屬於典型「低平米單價引流、五金開啟扇翻倍增項」套路。`,
        `提示単価 ¥${Math.round(quotedUnitRateCny)}/㎡ は実質単価 ¥${bom.effectiveUnitCnyPerM2}/㎡ を大きく下回っています。付帯費の別請求に警戒してください。`,
      ),
    );
  }
  if (verdict === "high_markup") {
    redFlags.push(
      tr(
        `High markup: quote is +${deltaPct}% (+¥${deltaCny.toLocaleString("en")}) above factory-direct all-in BOM. Request itemized unit rates for profile wall thickness, glass spec & hardware brand.`,
        `溢价偏高：报价高出全包参考价 ${deltaPct}%（+¥${deltaCny.toLocaleString("en")}），建议要求拆解型材品牌/壁厚、玻璃片数与五金明细并对比 2–3 家本地/佛山直发厂。`,
        `溢價偏高：報價高出全包參考價 ${deltaPct}%（+¥${deltaCny.toLocaleString("en")}），建議要求拆解型材品牌/壁厚、玻璃片數與五金明細並對比多間工廠。`,
        `割高傾向：参考積算より +${deltaPct}%（+¥${deltaCny.toLocaleString("en")}）高めです。アルミ肉厚・ガラス仕様・金物ブランドの内訳提示を求めましょう。`,
      ),
    );
  }

  negotiationQuestions.push(
    tr(
      "Does the quoted total include ALL opening sashes, 304 screens, multi-point locks, handles, and corner posts with zero per-sash extras?",
      "这份总价是否已经全包所有开启扇、304 金刚网纱窗、多点锁执手五金和转角立柱，复尺后不再按扇/按米加价？",
      "呢份總價係咪已經全包所有開啟扇、304 金剛網紗窗、多點鎖執手五金同轉角立柱，覆尺後唔再按扇/按米加價？",
      "この総額に全ての開き窓加算・304網戸・マルチポイント金物・コーナー支柱が含まれ、現調後の追加請求はありませんか？",
    ),
    tr(
      "Write exact aluminum wall thickness (≥ 1.8mm for high-floor 108 series), 3C glass stamp, Low-E coating position, and sealant brand into the contract.",
      "请把型材实测壁厚（高层 108 建议 ≥ 1.8mm）、玻璃 3C 钢印与 Low-E 镀膜面、室外耐候防水胶品牌写进合同补充条款。",
      "請將型材實測壁厚（高層 108 建議 ≥ 1.8mm）、玻璃 3C 鋼印與 Low-E 鍍膜面、室外耐候防水膠品牌寫進合約補充條款。",
      "アルミ肉厚（高層108は1.8mm以上）、強化ガラス認証刻印、Low-Eコーティング面、防水シーリング材銘柄を契約書に明記してください。",
    ),
    tr(
      "Are old-window demolition, debris haul-away, and crane hoisting for oversized glass panes included in this price?",
      "旧窗/栏杆拆除、建筑垃圾清运以及超大玻璃若进不了电梯的高空吊装费，是否全部包在此报价内？",
      "舊窗/欄杆拆除、建築垃圾清運以及超大玻璃若入唔到電梯嘅高空吊裝費，係咪全部包喺報價內？",
      "既存枠の撤去・廃材処分・エレベーター搬入不可時のクレーン揚重費は見積に含まれていますか？",
    ),
  );

  return {
    verdict,
    bomTotalCny: bomTotal,
    quotedTotalCny: quoted,
    deltaCny,
    deltaPct,
    ...(quotedUnitRateCny !== undefined ? { quotedUnitRateCny } : {}),
    effectiveUnitRateCny: bom.effectiveUnitCnyPerM2,
    suspectedHiddenAddonsCny,
    redFlags,
    explain,
    negotiationQuestions,
  };
}
