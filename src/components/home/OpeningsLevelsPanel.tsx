"use client";

// Stage 8: C-end Parametric Openings / Balcony Enclosure Costing + Multi-Level Floorplans & Staircase Studio.
import { useMemo, useState } from "react";
import { findMarket } from "@/lib/home/markets";
import {
  auditBalconyQuote,
  buildOpeningsBom,
  computeMullionCells,
  createOpeningFromPreset,
  formatOpeningDims,
  FRAME_COLOR_SWATCHES,
  GLASS_SPEC_LABEL,
  GLASS_SPECS,
  isDoorKind,
  OPENING_KIND_LABEL,
  OPENING_KINDS,
  OPENING_PRESETS,
  PROFILE_SERIES,
  PROFILE_SERIES_LABEL,
  suggestOpeningsForFloorplan,
  type OpeningConfig,
  type OpeningsSettings,
} from "@/lib/home/openings";
import {
  computeStairGeometry,
  createDuplexTemplate,
  defaultLevelsFromFloorplan,
  defaultStairForFloorplan,
  levelLabelForIndex,
  resolveLevelFloorplan,
  STAIR_KIND_LABEL,
  STAIR_KINDS,
  STAIR_MATERIAL_LABEL,
  STAIR_MATERIALS,
  summarizeMultiLevel,
  type FloorLevel,
  type LevelsSettings,
  type StairGeometry,
  type StairSpec,
} from "@/lib/home/levels";
import type { Design, Floorplan, I18n, Lang, Units } from "@/lib/home/types";
import { fmtArea, fmtLen, fmtRoomLen, inputOf, inputUnit, metresFrom, unitsOf } from "@/lib/home/units";
import { PanelHeader, SegmentedTabs } from "./PanelPrimitives";
import { money } from "./ui";

const tr = (en: string, hans: string, hant: string, ja: string): I18n => ({
  en,
  "zh-Hans": hans,
  "zh-Hant": hant,
  ja,
});

const COPY = {
  titleOpenings: tr("Windows, Doors & Balcony Enclosure", "自由门窗与封阳台核价", "自由門窗與封露台核價", "窓・ドア・バルコニー囲い見積"),
  titleLevels: tr("Multi-Level Floors & Staircases", "多楼层切换与参数化楼梯", "多樓層切換與參數化樓梯", "多階層間取り・階段設計"),
  subOpenings: tr("Windows & Balcony", "门窗封阳台", "門窗封露台", "窓・バルコニー"),
  subLevels: tr("Floors & Stairs", "多楼层楼梯", "多樓層樓梯", "多階層・階段"),
  autoOpenings: tr("Auto-match whole home", "一键配全屋门窗", "一鍵配全屋門窗", "全室の窓・ドアを自動提案"),
  addPreset: tr("+ Add preset…", "+ 添加门窗预设…", "+ 新增門窗預設…", "＋プリセット追加…"),
  duplicate: tr("Duplicate", "复制一樘", "複製一樘", "複製"),
  remove: tr("Delete", "删除", "刪除", "削除"),
  emptyOpenings: tr(
    "Start with one click to auto-match balcony enclosure, kitchen fluted-glass door & bedroom soundproof windows — with every hidden surcharge exposed.",
    "一键按当前户型生成封阳台、厨房长虹玻璃门与卧室隔音窗，自动拆清开启扇加价、转角立柱、Low-E 玻璃与高空吊装费。",
    "一鍵按現時戶型生成封露台、廚房長虹玻璃門同睡房隔音窗，自動拆清開啟扇加價、轉角立柱、Low-E 玻璃同高空吊裝費。",
    "ワンクリックで間取りに合わせたバルコニー囲い・リブガラス戸・防音窓を提案し、付帯費や安全要件を透明化します。",
  ),
  elevationTitle: tr("Parametric Mullion & Sash Elevation", "参数化分格立面预览", "參數化分格立面預覽", "パラメトリック立面プレビュー"),
  roomLink: tr("Room", "所属房间", "所屬房間", "対象部屋"),
  unassigned: tr("Unassigned", "未绑定", "未綁定", "未指定"),
  kind: tr("Opening type", "门窗类型", "門窗類型", "開口部タイプ"),
  profile: tr("Profile series", "型材系列", "型材系列", "サッシ系列"),
  glass: tr("Glass spec", "玻璃配置", "玻璃配置", "ガラス仕様"),
  width: tr("Total width", "总宽", "總寬", "総幅"),
  height: tr("Height", "高度", "高度", "高さ"),
  sill: tr("Sill height", "窗台高", "窗台高", "腰壁高さ"),
  bayDepth: tr("Bay sill depth", "飘窗台深", "飄窗台深", "出窓奥行"),
  cols: tr("Mullion bays", "竖向分格数", "豎向分格數", "縦分割数"),
  sashes: tr("Opening sashes", "开启扇数", "開啟扇數", "開き窓数"),
  corners: tr("Corner posts", "转角立柱数", "轉角立柱數", "コーナー支柱"),
  floor: tr("Building floor", "所在楼层", "所在樓層", "階数"),
  transom: tr("Safety lower transom", "下部安全横挺", "下部安全橫挺", "下部安全欄間"),
  screen: tr("304 diamond mesh screen", "304 金刚网纱窗", "304 金剛網紗窗", "304ステンレス網戸"),
  removeOld: tr("Old window demolition", "含拆旧与清运", "含拆舊與清運", "既存枠撤去・処分"),
  crane: tr("High-floor crane hoisting", "高空吊装费", "高空吊裝費", "高層クレーン揚重"),
  sealant: tr("Weatherproof silicone", "室外耐候防水胶", "室外耐候防水膠", "耐候防水シーリング"),
  costTitle: tr("Anti-Pitfall Cost Breakdown (Base vs Hidden Add-ons)", "防坑造价拆解（基础面积 vs 隐藏增项）", "防坑造價拆解（基礎面積 vs 隱藏增項）", "見積内訳（基本枠 vs 付帯加算）"),
  baseArea: tr("Headline base profile area", "基础型材面积价", "基礎型材面積價", "基本サッシ面積費"),
  sashAdd: tr("Opening-sash surcharges", "开启扇加价", "開啟扇加價", "開き窓加算"),
  glassAdd: tr("Low-E / acoustic / fluted upgrade", "玻璃升级加价", "玻璃升級加價", "ガラス仕様アップ"),
  cornerAdd: tr("Corner posts & reinforcement", "转角立柱与加强筋", "轉角立柱與加強筋", "コーナー支柱"),
  screenAdd: tr("304 screen mesh sashes", "304 金刚网纱扇", "304 金剛網紗扇", "網戸サッシ"),
  craneAdd: tr("High-floor crane & old-window removal", "高空吊装与拆旧清运", "高空吊裝與拆舊清運", "揚重・既存撤去費"),
  hwSealAdd: tr("Hardware, waterproof sealant & sill", "五金执手、防水胶与窗台石", "五金執手、防水膠與窗台石", "金物・防水シール・窓台"),
  allInTotal: tr("True all-in estimate", "真实全包落地估算", "真實全包落地估算", "実質総額目安"),
  effectiveRate: tr("True all-in unit rate", "折合真实单价", "折合真實單價", "実質平米単価"),
  addonsShare: tr("Hidden add-ons share", "增项占比", "增項佔比", "付帯費比率"),
  auditTitle: tr("Balcony / Window Vendor Quote Auditor", "封阳台 / 门窗商家报价避坑核对", "封露台 / 門窗商家報價避坑核對", "業者見積チェック（安値後出し検知）"),
  vendorTotal: tr("Vendor quoted total (CNY)", "商家总报价 (¥)", "商家總報價 (¥)", "業者提示総額 (¥)"),
  vendorUnit: tr("Headline rate (CNY/m², optional)", "口头平米单价 (¥/㎡，选填)", "口頭平米單價 (¥/㎡，選填)", "提示平米単価 (¥/㎡・任意)"),
  runAudit: tr("Audit quote", "立即核价防坑", "立即核價防坑", "見積をチェック"),
  safetyTitle: tr("Structural Safety & Compliance Notes", "结构抗风压与安全玻璃校核", "結構抗風壓與安全玻璃校核", "構造・安全ガラス基準チェック"),
  // Multi-level copy
  enableDuplex: tr("Create 2F Duplex", "一键生成两层复式", "一鍵生成兩層複式", "2階建てメゾネットを作成"),
  enableVilla: tr("Create B1 + 1F + 2F Villa", "一键生成 地下室+1F+2F", "一鍵生成 地庫+1F+2F", "地下＋1F＋2Fを作成"),
  backSingle: tr("Back to single-level", "恢复单层模式", "恢復單層模式", "単層に戻す"),
  addUpper: tr("+ Add upper floor", "+ 新增上一层", "+ 新增上一層", "＋上階を追加"),
  grossArea: tr("Total gross area", "多楼层总面积", "多樓層總面積", "延床面積合計"),
  levelCount: tr("Levels", "楼层数", "樓層數", "階層数"),
  activeLevel: tr("Active floor view", "当前查看楼层", "現時查看樓層", "表示中の階"),
  stack3d: tr("Show stacked 3D slabs & stairs", "3D 堆叠显示各楼层与楼梯", "3D 堆疊顯示各樓層與樓梯", "3Dで各階スラブ・階段を表示"),
  riserTitle: tr("Vertical Plumbing & Electrical Riser Alignment", "跨楼层给排水/湿区立管垂直对齐检查", "跨樓層給排水/濕區立管垂直對齊檢查", "上下階 水回り立管（PS）整合チェック"),
  stairTitle: tr("Parametric Staircase & Blondel Comfort Check", "参数化楼梯与布隆代尔舒适度校核", "參數化樓梯與布隆代爾舒適度校核", "パラメトリック階段・ブロンデル快適性チェック"),
  stairKind: tr("Stair geometry", "楼梯形态", "樓梯形態", "階段形状"),
  stairWidth: tr("Clear width", "楼梯净宽", "樓梯淨寬", "階段有効幅"),
  floorToFloor: tr("Floor-to-floor rise", "层高（楼板顶到顶）", "層高（樓板頂到頂）", "階高（床面〜上階床面）"),
  targetRiser: tr("Target riser h (mm)", "目标踏高 h (mm)", "目標踏高 h (mm)", "目標蹴上げ h (mm)"),
  treadDepth: tr("Tread depth b (mm)", "踏面深度 b (mm)", "踏面深度 b (mm)", "踏面奥行 b (mm)"),
  turnDir: tr("Turn direction", "转向", "轉向", "折れ方向"),
  turnRight: tr("Turn right", "右转", "右轉", "右折れ"),
  turnLeft: tr("Turn left", "左转", "左轉", "左折れ"),
  stairMat: tr("Finish & structure", "踏步与结构材质", "踏步與結構材質", "仕上げ・構造"),
  handrail: tr("Continuous 900mm handrail", "连续 900mm 安全扶手", "連續 900mm 安全扶手", "連続手すり（高さ900mm）"),
  blondelIdeal: tr("Blondel Ideal (600–630 mm)", "布隆代尔舒适达标 (600–630 mm)", "布隆代爾舒適達標 (600–630 mm)", "ブロンデル理想帯 (600〜630mm)"),
  blondelWarn: tr("Acceptable — fine-tune", "勉强可用 — 建议微调", "勉強可用 — 建議微調", "許容範囲 — 微調整推奨"),
  blondelBad: tr("Uncomfortable stride", "踏步比例不舒适", "踏步比例唔舒適", "歩行快適性NG"),
  risersLabel: tr("Risers", "总步数", "總步數", "段数"),
  pitchLabel: tr("Pitch", "坡度", "坡度", "勾配"),
  headroomLabel: tr("Headroom", "净空高", "淨空高", "頭上有効高"),
  footprintLabel: tr("Footprint", "占地面积", "佔地面積", "占有面積"),
  verdictLabels: {
    fair: tr("Fair market range", "报价处于合理区间", "報價處於合理區間", "適正価格帯"),
    low_bait: tr("Low-bait hidden add-on trap!", "低价切入增项陷阱预警！", "低價切入增項陷阱預警！", "安値後出し請求リスク！"),
    missing_addons: tr("Likely missing add-ons", "疑似漏报关键增项", "疑似漏報關鍵增項", "付帯項目抜けの恐れ"),
    high_markup: tr("High showroom markup", "门店溢价偏高", "門店溢價偏高", "割高見積り傾向"),
  },
};

/** Crisp SVG elevation drawing of the selected parametric opening with mullions, sashes & dimensions. */
function OpeningElevationSvg({ cfg, units }: { cfg: OpeningConfig; units: Units }) {
  const cells = useMemo(() => computeMullionCells(cfg), [cfg]);
  const padX = 48;
  const padY = 38;
  const maxDrawW = 360;
  const maxDrawH = 220;
  const scale = Math.min(maxDrawW / Math.max(400, cfg.widthMm), maxDrawH / Math.max(400, cfg.heightMm));
  const dw = Math.round(cfg.widthMm * scale);
  const dh = Math.round(cfg.heightMm * scale);
  const vbW = dw + padX * 2;
  const vbH = dh + padY * 2 + (cfg.kind === "bay_window" ? 18 : 0);

  return (
    <svg className="st8-elev-svg" viewBox={`0 0 ${vbW} ${vbH}`} role="img" aria-label="Opening elevation preview">
      {/* Outer frame */}
      <rect x={padX} y={padY} width={dw} height={dh} fill={cfg.frameColor} rx={3} />
      {/* Cells */}
      {cells.map((cell) => {
        const x = padX + cell.xMm * scale;
        const y = padY + cell.yMm * scale;
        const w = cell.widthMm * scale;
        const h = cell.heightMm * scale;
        const inset = Math.max(2, (cell.operable ? 5 : 2.5));
        const isFluted = cfg.glass === "fluted_tempered";
        const isLowE = cfg.glass === "double_lowe" || cfg.glass === "triple_lowe";
        const glassFill = isFluted ? "#e6f0f3" : isLowE ? "#c5e4ec" : "#d8ebf5";

        return (
          <g key={`${cell.col}-${cell.row}`}>
            {cell.operable && (
              <rect x={x + 1.5} y={y + 1.5} width={Math.max(4, w - 3)} height={Math.max(4, h - 3)} fill="none" stroke="#F8FAFC" strokeWidth={1.2} strokeDasharray="3 2" />
            )}
            <rect
              x={x + inset}
              y={y + inset}
              width={Math.max(4, w - inset * 2)}
              height={Math.max(4, h - inset * 2)}
              fill={glassFill}
              stroke={cfg.frameColor}
              strokeWidth={1.2}
            />
            {/* Fluted glass vertical lines */}
            {isFluted &&
              Array.from({ length: Math.max(4, Math.min(16, Math.floor(w / 7))) }).map((_, i, arr) => {
                const lx = x + inset + ((w - inset * 2) * (i + 1)) / (arr.length + 1);
                return <line key={i} x1={lx} y1={y + inset} x2={lx} y2={y + h - inset} stroke="#9bb7c2" strokeWidth={0.8} opacity={0.75} />;
              })}
            {/* Casement hinge triangle or sliding/folding arrow */}
            {cell.operable && !isDoorKind(cfg.kind) && cfg.kind !== "sliding_window" && (
              <>
                <polyline
                  points={`${x + inset},${y + inset} ${x + w - inset},${y + h / 2} ${x + inset},${y + h - inset}`}
                  fill="none"
                  stroke="#365768"
                  strokeWidth={1.1}
                  strokeDasharray="4 3"
                />
                <rect x={x + w - inset - 4} y={y + h / 2 - 7} width={3} height={14} rx={1} fill="#1f2326" />
              </>
            )}
            {cell.operable && (isDoorKind(cfg.kind) || cfg.kind === "sliding_window") && (
              <g stroke="#2a4858" strokeWidth={1.3} fill="none">
                <line x1={x + w * 0.3} y1={y + h * 0.5} x2={x + w * 0.7} y2={y + h * 0.5} />
                <polyline points={`${x + w * 0.62},${y + h * 0.44} ${x + w * 0.7},${y + h * 0.5} ${x + w * 0.62},${y + h * 0.56}`} />
              </g>
            )}
            {/* Screen mesh corner tag */}
            {cell.hasScreen && (
              <text x={x + inset + 4} y={y + inset + 11} fontSize={8} fill="#1f4d36" fontWeight={600}>
                304
              </text>
            )}
            {/* Pane area label */}
            <text x={x + w / 2} y={y + h - inset - 5} textAnchor="middle" fontSize={9} fill="#26404d">
              {cell.paneAreaM2}m²
            </text>
          </g>
        );
      })}
      {/* Corner post badges */}
      {cfg.cornerPosts > 0 && (
        <>
          <rect x={padX - 5} y={padY - 2} width={6} height={dh + 4} fill="#b45309" rx={1} />
          {cfg.cornerPosts >= 2 && <rect x={padX + dw - 1} y={padY - 2} width={6} height={dh + 4} fill="#b45309" rx={1} />}
        </>
      )}
      {/* Bay window stone sill */}
      {cfg.kind === "bay_window" && (
        <rect x={padX - 6} y={padY + dh + 2} width={dw + 12} height={12} fill="#ded8cc" stroke="#8f8677" strokeWidth={1} rx={2} />
      )}
      {/* Dimension lines */}
      <g stroke="#6b645a" strokeWidth={1} fontSize={10} fill="#443d35">
        <line x1={padX} y1={padY - 14} x2={padX + dw} y2={padY - 14} />
        <text x={padX + dw / 2} y={padY - 19} textAnchor="middle" fontWeight={600}>
          {fmtLen(cfg.widthMm / 1000, units)}
        </text>
        <line x1={padX - 14} y1={padY} x2={padX - 14} y2={padY + dh} />
        <text
          x={padX - 18}
          y={padY + dh / 2}
          textAnchor="middle"
          fontWeight={600}
          transform={`rotate(-90 ${padX - 18} ${padY + dh / 2})`}
        >
          {fmtLen(cfg.heightMm / 1000, units)}
        </text>
      </g>
    </svg>
  );
}

/** Crisp dual SVG preview of a parametric staircase (Top-down footprint + side elevation profile). */
function StairPreviewSvg({ geo, units }: { geo: StairGeometry; units: Units }) {
  const { boundingBox: bb, footprintPolygon: poly, validation: val } = geo;
  const spanX = Math.max(1.2, bb.maxX - bb.minX);
  const spanZ = Math.max(1.2, bb.maxZ - bb.minZ);
  const scale = Math.min(150 / spanX, 130 / spanZ);
  const planPts = poly.map((p) => `${(24 + (p.x - bb.minX) * scale).toFixed(1)},${(24 + (p.z - bb.minZ) * scale).toFixed(1)}`).join(" ");

  // Side-section stepped profile on right half
  const secX0 = 215;
  const secY0 = 152;
  const secW = 165;
  const secH = 116;
  const steps = Math.min(22, Math.max(4, geo.riserCount));
  const stepDx = secW / steps;
  const stepDy = secH / steps;
  const stairPath = Array.from({ length: steps })
    .map((_, i) => `L ${(secX0 + i * stepDx).toFixed(1)} ${(secY0 - (i + 1) * stepDy).toFixed(1)} L ${(secX0 + (i + 1) * stepDx).toFixed(1)} ${(secY0 - (i + 1) * stepDy).toFixed(1)}`)
    .join(" ");

  const tone = val.blondelStatus === "ideal" ? "#2f6b47" : val.blondelStatus === "acceptable" ? "#b45309" : "#b91c1c";

  return (
    <svg className="st8-elev-svg" viewBox="0 0 405 182" role="img" aria-label="Staircase plan and section preview">
      {/* Left: Plan footprint */}
      <text x={18} y={14} fontSize={10} fill="#5c554b" fontWeight={600}>
        PLAN · {fmtArea(geo.footprintAreaM2, units)}
      </text>
      <polygon points={planPts} fill="#efe7da" stroke="#5b4e3e" strokeWidth={1.6} />
      {geo.boxes
        .filter((b) => b.kind === "tread" || b.kind === "landing")
        .map((b) => {
          const cx = 24 + (b.cx - bb.minX) * scale;
          const cz = 24 + (b.cz - bb.minZ) * scale;
          return (
            <circle key={b.id} cx={cx} cy={cz} r={b.kind === "landing" ? 3.5 : 1.7} fill={b.kind === "landing" ? "#8c6239" : "#a7845d"} />
          );
        })}

      {/* Divider */}
      <line x1={198} y1={12} x2={198} y2={170} stroke="#ddd6ca" strokeDasharray="3 3" />

      {/* Right: Section */}
      <text x={212} y={14} fontSize={10} fill="#5c554b" fontWeight={600}>
        SECTION · {geo.riserCount} × {geo.riserHeightMm}mm / {geo.treadDepthMm}mm
      </text>
      <path d={`M ${secX0} ${secY0} ${stairPath} L ${secX0 + secW} ${secY0} Z`} fill="#e8dcc8" stroke="#4f4335" strokeWidth={1.5} />
      {geo.spec.hasHandrail && (
        <line x1={secX0} y1={secY0 - 24} x2={secX0 + secW} y2={secY0 - secH - 24} stroke="#2f3338" strokeWidth={2} />
      )}
      <text x={secX0 + secW / 2} y={172} textAnchor="middle" fontSize={10} fontWeight={700} fill={tone}>
        2h + b = {val.blondelMm} mm · {val.pitchDeg}° · H {fmtRoomLen(val.headroomM, units)}
      </text>
    </svg>
  );
}

export type OpeningsLevelsPanelProps = {
  fp: Floorplan;
  design: Design;
  lang: Lang;
  locked: boolean;
  onSaveOpenings: (next: OpeningsSettings) => Promise<boolean>;
  onSaveLevels: (next: LevelsSettings) => Promise<boolean>;
};

export function OpeningsLevelsPanel({
  fp,
  design,
  lang,
  locked,
  onSaveOpenings,
  onSaveLevels,
}: OpeningsLevelsPanelProps) {
  const [subTab, setSubTab] = useState<"openings" | "levels">("openings");
  const [selectedId, setSelectedId] = useState<string | null>(() => design.openings?.items?.[0]?.id ?? null);
  const [vendorTotalInput, setVendorTotalInput] = useState<string>("");
  const [vendorUnitInput, setVendorUnitInput] = useState<string>("");

  const units = unitsOf(design);
  const market = findMarket(design.market);
  const curCode = market?.currency ?? "CNY";
  const perCny = market?.perCny ?? 1;
  const fmtMoney = (cny: number) => `${money(curCode, cny * perCny)} (¥${Math.round(cny).toLocaleString("en")})`;

  const openings: OpeningsSettings = design.openings ?? { items: [], buildingFloor: 8 };
  const bom = useMemo(() => buildOpeningsBom(openings, design.market), [openings, design.market]);
  const activeItem = openings.items.find((o) => o.id === selectedId) ?? openings.items[0] ?? null;
  const activeBreakdown = activeItem ? bom.items.find((b) => b.config.id === activeItem.id) ?? null : null;

  const auditResult = useMemo(() => {
    const tot = Number(vendorTotalInput);
    if (!Number.isFinite(tot) || tot <= 0 || bom.totalOpenings === 0) return null;
    const unit = Number(vendorUnitInput);
    return auditBalconyQuote(bom, tot, Number.isFinite(unit) && unit > 0 ? unit : undefined);
  }, [bom, vendorTotalInput, vendorUnitInput]);

  // Multi-level state
  const levels: LevelsSettings = useMemo(
    () => design.levels ?? defaultLevelsFromFloorplan(fp, design.electric?.ceilingH ?? 2.8),
    [design.levels, fp, design.electric?.ceilingH],
  );
  const levelSummary = useMemo(
    () => summarizeMultiLevel(fp, levels, { household: design.household, utilityPoints: design.utilityPoints }),
    [fp, levels, design.household, design.utilityPoints],
  );
  const activeLevelObj: FloorLevel =
    levels.levels.find((l) => l.levelIndex === levels.activeLevelIndex) ?? levels.levels[0];
  const activeLevelFp = useMemo(() => resolveLevelFloorplan(fp, levels), [fp, levels]);
  const stairLevel = levels.levels.find((l) => l.stairSpec) ?? levels.levels.find((l) => l.levelIndex === 0) ?? levels.levels[0];
  const stairGeo = useMemo(
    () =>
      stairLevel?.stairSpec
        ? computeStairGeometry(stairLevel.stairSpec, { household: design.household, ceilingHeightM: stairLevel.ceilingHeightM })
        : null,
    [stairLevel, design.household],
  );

  const commitOpenings = async (next: OpeningsSettings, focusId?: string) => {
    if (focusId) setSelectedId(focusId);
    await onSaveOpenings(next);
  };

  const updateActiveOpening = (patch: Partial<OpeningConfig>) => {
    if (!activeItem) return;
    const nextItems = openings.items.map((o) => (o.id === activeItem.id ? { ...o, ...patch } : o));
    void commitOpenings({ ...openings, items: nextItems });
  };

  const addOpeningPreset = (presetId: string) => {
    if (!presetId) return;
    const id = `op-${Date.now().toString(36).slice(-4)}`;
    const item = createOpeningFromPreset(presetId, {
      id,
      floorLevel: openings.buildingFloor ?? 8,
    });
    void commitOpenings({ ...openings, items: [...openings.items, item] }, id);
  };

  const updateStair = (patch: Partial<StairSpec>) => {
    if (!stairLevel) return;
    const baseStair = stairLevel.stairSpec ?? defaultStairForFloorplan(fp);
    const nextLevels: LevelsSettings = {
      ...levels,
      levels: levels.levels.map((l) =>
        l.levelIndex === stairLevel.levelIndex ? { ...l, stairSpec: { ...baseStair, ...patch } } : l,
      ),
    };
    void onSaveLevels(nextLevels);
  };

  return (
    <div className="st8-panel">
      <div className="soft-card st8-head-card">
        <PanelHeader
          title={subTab === "openings" ? COPY.titleOpenings[lang] : COPY.titleLevels[lang]}
          lang={lang}
        />
        <SegmentedTabs
          value={subTab}
          onChange={setSubTab}
          ariaLabel={COPY.subOpenings[lang]}
          className="st8-subtabs"
          items={[
            { id: "openings", label: COPY.subOpenings[lang], badge: bom.totalOpenings },
            { id: "levels", label: COPY.subLevels[lang], badge: `${levelSummary.levelCount}F` },
          ]}
        />
      </div>

      {subTab === "openings" && (
        <div className="st8-stack">
          {/* Toolbar */}
          <div className="soft-card st8-toolbar">
            <div className="st8-actions">
              <button
                type="button"
                className="btn-pill primary small"
                disabled={locked}
                onClick={() => {
                  const next = suggestOpeningsForFloorplan(fp, openings.buildingFloor ?? 8);
                  void commitOpenings(next, next.items[0]?.id);
                }}
              >
                {COPY.autoOpenings[lang]}
              </button>
              <select
                className="cab-preset-select"
                value=""
                disabled={locked}
                aria-label={COPY.addPreset[lang]}
                onChange={(e) => addOpeningPreset(e.target.value)}
              >
                <option value="">{COPY.addPreset[lang]}</option>
                {OPENING_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label[lang]} ({formatOpeningDims(p.defaults, units)})
                  </option>
                ))}
              </select>
            </div>
            {openings.items.length > 0 && (
              <div className="st8-pills">
                {openings.items.map((o, i) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`scope-chip${activeItem?.id === o.id ? " active" : ""}`}
                    onClick={() => setSelectedId(o.id)}
                  >
                    #{i + 1} {o.name || OPENING_KIND_LABEL[o.kind][lang]} · {formatOpeningDims(o, units)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {!activeItem ? (
            <div className="soft-card st8-empty">
              <p className="muted">{COPY.emptyOpenings[lang]}</p>
              <div className="cab-preset-grid">
                {OPENING_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="cab-preset-card"
                    disabled={locked}
                    onClick={() => addOpeningPreset(p.id)}
                  >
                    <b>{p.label[lang]}</b>
                    <small className="muted">{formatOpeningDims(p.defaults, units)}</small>
                    <small>{p.blurb[lang]}</small>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* Elevation preview + parametric editor */}
              <div className="st8-grid-2">
                <div className="soft-card st8-card">
                  <div className="row-between">
                    <h4>{COPY.elevationTitle[lang]}</h4>
                    <div className="cab-inline-btns">
                      <button
                        type="button"
                        className="btn-pill ghost small"
                        disabled={locked}
                        onClick={() => {
                          const id = `op-${Date.now().toString(36).slice(-4)}`;
                          void commitOpenings({ ...openings, items: [...openings.items, { ...structuredClone(activeItem), id }] }, id);
                        }}
                      >
                        {COPY.duplicate[lang]}
                      </button>
                      <button
                        type="button"
                        className="btn-pill ghost small danger"
                        disabled={locked}
                        onClick={() => {
                          const next = openings.items.filter((o) => o.id !== activeItem.id);
                          void commitOpenings({ ...openings, items: next }, next[0]?.id);
                        }}
                      >
                        {COPY.remove[lang]}
                      </button>
                    </div>
                  </div>
                  <OpeningElevationSvg cfg={activeItem} units={units} />
                  {activeBreakdown && (
                    <div className="st8-kpis">
                      <div className="st8-kpi">
                        <small>{COPY.allInTotal[lang]}</small>
                        <b>{fmtMoney(activeBreakdown.totalCny)}</b>
                      </div>
                      <div className="st8-kpi">
                        <small>{COPY.effectiveRate[lang]}</small>
                        <b>¥{activeBreakdown.effectiveUnitCnyPerM2}/m²</b>
                      </div>
                      <div className="st8-kpi">
                        <small>{COPY.addonsShare[lang]}</small>
                        <b className={activeBreakdown.hiddenAddonsPct >= 30 ? "st8-warn-txt" : ""}>
                          {activeBreakdown.hiddenAddonsPct}%
                        </b>
                      </div>
                    </div>
                  )}
                </div>

                <div className="soft-card st8-card">
                  <div className="cab-form-grid">
                    <label className="field">
                      <span>{COPY.roomLink[lang]}</span>
                      <select
                        value={activeItem.roomId ?? ""}
                        disabled={locked}
                        onChange={(e) => updateActiveOpening({ roomId: e.target.value || undefined })}
                      >
                        <option value="">{COPY.unassigned[lang]}</option>
                        {fp.rooms.map((r) => (
                          <option key={r.id} value={r.id}>{r.name[lang]}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>{COPY.kind[lang]}</span>
                      <select
                        value={activeItem.kind}
                        disabled={locked}
                        onChange={(e) => updateActiveOpening({ kind: e.target.value as OpeningConfig["kind"] })}
                      >
                        {OPENING_KINDS.map((k) => (
                          <option key={k} value={k}>{OPENING_KIND_LABEL[k][lang]}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>{COPY.profile[lang]}</span>
                      <select
                        value={activeItem.profile}
                        disabled={locked}
                        onChange={(e) => updateActiveOpening({ profile: e.target.value as OpeningConfig["profile"] })}
                      >
                        {PROFILE_SERIES.map((p) => (
                          <option key={p} value={p}>{PROFILE_SERIES_LABEL[p][lang]}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>{COPY.glass[lang]}</span>
                      <select
                        value={activeItem.glass}
                        disabled={locked}
                        onChange={(e) => updateActiveOpening({ glass: e.target.value as OpeningConfig["glass"] })}
                      >
                        {GLASS_SPECS.map((g) => (
                          <option key={g} value={g}>{GLASS_SPEC_LABEL[g][lang]}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>{COPY.width[lang]} ({inputUnit(units)})</span>
                      <input
                        type="number"
                        disabled={locked}
                        value={inputOf(activeItem.widthMm / 1000, units)}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v > 0) updateActiveOpening({ widthMm: Math.round(metresFrom(v, units) * 1000) });
                        }}
                      />
                    </label>
                    <label className="field">
                      <span>{COPY.height[lang]} ({inputUnit(units)})</span>
                      <input
                        type="number"
                        disabled={locked}
                        value={inputOf(activeItem.heightMm / 1000, units)}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v > 0) updateActiveOpening({ heightMm: Math.round(metresFrom(v, units) * 1000) });
                        }}
                      />
                    </label>
                    {!isDoorKind(activeItem.kind) && (
                      <label className="field">
                        <span>{COPY.sill[lang]} ({inputUnit(units)})</span>
                        <input
                          type="number"
                          disabled={locked}
                          value={inputOf(activeItem.sillHeightMm / 1000, units)}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v >= 0) updateActiveOpening({ sillHeightMm: Math.round(metresFrom(v, units) * 1000) });
                          }}
                        />
                      </label>
                    )}
                    {activeItem.kind === "bay_window" && (
                      <label className="field">
                        <span>{COPY.bayDepth[lang]} ({inputUnit(units)})</span>
                        <input
                          type="number"
                          disabled={locked}
                          value={inputOf((activeItem.bayDepthMm ?? 600) / 1000, units)}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v > 0) updateActiveOpening({ bayDepthMm: Math.round(metresFrom(v, units) * 1000) });
                          }}
                        />
                      </label>
                    )}
                    <label className="field">
                      <span>{COPY.cols[lang]}</span>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        disabled={locked}
                        value={activeItem.mullionCols}
                        onChange={(e) => updateActiveOpening({ mullionCols: Number(e.target.value) || 1 })}
                      />
                    </label>
                    <label className="field">
                      <span>{COPY.sashes[lang]}</span>
                      <input
                        type="number"
                        min={0}
                        max={activeItem.mullionCols}
                        disabled={locked}
                        value={activeItem.openingSashes}
                        onChange={(e) => updateActiveOpening({ openingSashes: Number(e.target.value) || 0 })}
                      />
                    </label>
                    <label className="field">
                      <span>{COPY.corners[lang]}</span>
                      <input
                        type="number"
                        min={0}
                        max={4}
                        disabled={locked}
                        value={activeItem.cornerPosts}
                        onChange={(e) => updateActiveOpening({ cornerPosts: Number(e.target.value) || 0 })}
                      />
                    </label>
                    <label className="field">
                      <span>{COPY.floor[lang]}</span>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        disabled={locked}
                        value={activeItem.floorLevel}
                        onChange={(e) => updateActiveOpening({ floorLevel: Number(e.target.value) || 1 })}
                      />
                    </label>
                  </div>

                  {/* Frame color swatches & switches */}
                  <div className="st8-checks">
                    <div className="tiling-swatches">
                      {FRAME_COLOR_SWATCHES.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          className={`tiling-swatch${activeItem.frameColor === sw.hex ? " on" : ""}`}
                          style={{ background: sw.hex }}
                          title={sw.label[lang]}
                          disabled={locked}
                          onClick={() => updateActiveOpening({ frameColor: sw.hex })}
                        />
                      ))}
                    </div>
                    {!isDoorKind(activeItem.kind) && (
                      <>
                        <label className="tiling-check">
                          <input type="checkbox" checked={Boolean(activeItem.transomRow)} disabled={locked} onChange={(e) => updateActiveOpening({ transomRow: e.target.checked })} />
                          <span>{COPY.transom[lang]}</span>
                        </label>
                        <label className="tiling-check">
                          <input type="checkbox" checked={activeItem.hasScreenMesh} disabled={locked} onChange={(e) => updateActiveOpening({ hasScreenMesh: e.target.checked })} />
                          <span>{COPY.screen[lang]}</span>
                        </label>
                      </>
                    )}
                    <label className="tiling-check">
                      <input type="checkbox" checked={Boolean(activeItem.removeOldWindow)} disabled={locked} onChange={(e) => updateActiveOpening({ removeOldWindow: e.target.checked })} />
                      <span>{COPY.removeOld[lang]}</span>
                    </label>
                    <label className="tiling-check">
                      <input type="checkbox" checked={Boolean(activeBreakdown?.craneRequired)} disabled={locked} onChange={(e) => updateActiveOpening({ needsCrane: e.target.checked })} />
                      <span>{COPY.crane[lang]}</span>
                    </label>
                    <label className="tiling-check">
                      <input type="checkbox" checked={activeItem.waterproofSealant !== false} disabled={locked} onChange={(e) => updateActiveOpening({ waterproofSealant: e.target.checked })} />
                      <span>{COPY.sealant[lang]}</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Whole-Home Anti-Pitfall Cost Card + Balcony Quote Auditor */}
              <div className="st8-grid-2">
                <div className="soft-card st8-card">
                  <h4>{COPY.costTitle[lang]}</h4>
                  <table className="cab-table">
                    <tbody>
                      <tr>
                        <td>{COPY.baseArea[lang]} ({fmtArea(bom.totalBilledAreaM2, units)})</td>
                        <td><b>¥{bom.baseAreaCny.toLocaleString("en")}</b></td>
                      </tr>
                      <tr>
                        <td>{COPY.sashAdd[lang]} ({bom.totalOpeningSashes})</td>
                        <td className="st8-warn-txt">+¥{bom.openingSashSurchargeCny.toLocaleString("en")}</td>
                      </tr>
                      <tr>
                        <td>{COPY.glassAdd[lang]}</td>
                        <td>+¥{bom.glassUpgradeCny.toLocaleString("en")}</td>
                      </tr>
                      <tr>
                        <td>{COPY.cornerAdd[lang]} ({bom.totalCornerPosts})</td>
                        <td>+¥{bom.cornerPostCny.toLocaleString("en")}</td>
                      </tr>
                      <tr>
                        <td>{COPY.screenAdd[lang]}</td>
                        <td>+¥{bom.screenMeshCny.toLocaleString("en")}</td>
                      </tr>
                      <tr>
                        <td>{COPY.craneAdd[lang]}</td>
                        <td className="st8-warn-txt">+¥{bom.craneAndRemovalCny.toLocaleString("en")}</td>
                      </tr>
                      <tr>
                        <td>{COPY.hwSealAdd[lang]}</td>
                        <td>+¥{bom.waterproofAndHardwareCny.toLocaleString("en")}</td>
                      </tr>
                      <tr>
                        <td><b>{COPY.allInTotal[lang]}</b> ({fmtArea(bom.totalGrossAreaM2, units)})</td>
                        <td><b>{fmtMoney(bom.totalCny)}</b></td>
                      </tr>
                    </tbody>
                  </table>
                  {bom.pitfallAlerts.length > 0 && (
                    <ul className="st8-alerts">
                      {bom.pitfallAlerts.map((a, i) => <li key={i}>{a[lang]}</li>)}
                    </ul>
                  )}
                </div>

                <div className="soft-card st8-card">
                  <h4>{COPY.auditTitle[lang]}</h4>
                  <div className="cab-form-grid">
                    <label className="field">
                      <span>{COPY.vendorTotal[lang]}</span>
                      <input
                        type="number"
                        placeholder={String(bom.totalCny)}
                        value={vendorTotalInput}
                        onChange={(e) => setVendorTotalInput(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>{COPY.vendorUnit[lang]}</span>
                      <input
                        type="number"
                        placeholder="680"
                        value={vendorUnitInput}
                        onChange={(e) => setVendorUnitInput(e.target.value)}
                      />
                    </label>
                  </div>
                  {auditResult && (
                    <div className={`st8-audit-box ${auditResult.verdict === "fair" ? "ok" : "warn"}`}>
                      <b>
                        {COPY.verdictLabels[auditResult.verdict][lang]} ({auditResult.deltaPct >= 0 ? "+" : ""}{auditResult.deltaPct}%)
                      </b>
                      {auditResult.explain.map((e, i) => <p key={i} className="small">{e[lang]}</p>)}
                      {auditResult.redFlags.length > 0 && (
                        <ul className="st8-alerts">
                          {auditResult.redFlags.map((rf, i) => <li key={i}>{rf[lang]}</li>)}
                        </ul>
                      )}
                      <details className="tiling-explain">
                        <summary>{COPY.runAudit[lang]} ({auditResult.negotiationQuestions.length})</summary>
                        <ul className="st8-alerts">
                          {auditResult.negotiationQuestions.map((q, i) => <li key={i}>{q[lang]}</li>)}
                        </ul>
                      </details>
                    </div>
                  )}
                  {bom.complianceNotes.length > 0 && (
                    <div className="st8-compliance">
                      <h5>{COPY.safetyTitle[lang]}</h5>
                      <ul className="st8-alerts">
                        {bom.complianceNotes.slice(0, 6).map((n) => (
                          <li key={n.id} className={`st8-lvl-${n.level}`}>{n.message[lang]}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {subTab === "levels" && (
        <div className="st8-stack">
          {/* Floor switcher & multi-level toolbar */}
          <div className="soft-card st8-toolbar">
            <div className="st8-actions">
              <button
                type="button"
                className="btn-pill primary small"
                disabled={locked}
                onClick={() => void onSaveLevels(createDuplexTemplate(fp, { ceilingHeightM: design.electric?.ceilingH ?? 2.8, stairKind: "l_shaped" }))}
              >
                {COPY.enableDuplex[lang]}
              </button>
              <button
                type="button"
                className="btn-pill ghost small"
                disabled={locked}
                onClick={() => void onSaveLevels(createDuplexTemplate(fp, { ceilingHeightM: design.electric?.ceilingH ?? 2.8, stairKind: "u_shaped", includeBasement: true }))}
              >
                {COPY.enableVilla[lang]}
              </button>
              {levels.enabled && (
                <>
                  <button
                    type="button"
                    className="btn-pill ghost small"
                    disabled={locked || levels.levels.length >= 5}
                    onClick={() => {
                      const top = levels.levels[levels.levels.length - 1];
                      const nextIdx = (top?.levelIndex ?? 0) + 1;
                      const ceil = top?.ceilingHeightM ?? 2.8;
                      const slab = top?.slabThicknessM ?? 0.18;
                      const nextLvl: FloorLevel = {
                        id: `lvl-${nextIdx}`,
                        levelIndex: nextIdx,
                        label: levelLabelForIndex(nextIdx),
                        elevationM: Math.round(((top?.elevationM ?? 0) + ceil + slab) * 100) / 100,
                        ceilingHeightM: ceil,
                        slabThicknessM: slab,
                        rooms: structuredClone(top?.rooms ?? fp.rooms).map((r) => ({ ...r, id: `f${nextIdx + 1}-${r.id}` })),
                      };
                      void onSaveLevels({ ...levels, activeLevelIndex: nextIdx, levels: [...levels.levels, nextLvl] });
                    }}
                  >
                    {COPY.addUpper[lang]}
                  </button>
                  <button
                    type="button"
                    className="btn-pill ghost small"
                    disabled={locked}
                    onClick={() => void onSaveLevels(defaultLevelsFromFloorplan(fp, design.electric?.ceilingH ?? 2.8))}
                  >
                    {COPY.backSingle[lang]}
                  </button>
                </>
              )}
              {levels.enabled && (
                <label className="tiling-check">
                  <input
                    type="checkbox"
                    checked={levels.showStacked3D !== false}
                    disabled={locked}
                    onChange={(e) => void onSaveLevels({ ...levels, showStacked3D: e.target.checked })}
                  />
                  <span>{COPY.stack3d[lang]}</span>
                </label>
              )}
            </div>

            {/* Floor Switcher Pills + Area Rollup KPIs */}
            <div className="st8-kpis">
              <div className="st8-kpi">
                <small>{COPY.grossArea[lang]}</small>
                <b>{fmtArea(levelSummary.totalGrossAreaM2, units)}</b>
              </div>
              <div className="st8-kpi">
                <small>{COPY.levelCount[lang]}</small>
                <b>{levelSummary.levelCount}</b>
              </div>
              <div className="st8-kpi">
                <small>{COPY.activeLevel[lang]}</small>
                <b>{activeLevelObj?.label[lang]} ({activeLevelFp.rooms.length})</b>
              </div>
            </div>

            <div className="st8-pills">
              {levelSummary.perLevel.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={`scope-chip${levels.activeLevelIndex === l.levelIndex ? " active" : ""}`}
                  disabled={locked}
                  onClick={() => void onSaveLevels({ ...levels, activeLevelIndex: l.levelIndex })}
                >
                  {l.label[lang]} · {fmtArea(l.areaM2, units)} · H {fmtRoomLen(l.ceilingHeightM, units)}
                </button>
              ))}
            </div>
          </div>

          {/* Parametric Staircase Designer & Blondel Comfort Check */}
          {levels.enabled && stairLevel && (
            <div className="st8-grid-2">
              <div className="soft-card st8-card">
                <div className="row-between">
                  <h4>{COPY.stairTitle[lang]}</h4>
                  {stairGeo && (
                    <span className={`chip ${stairGeo.validation.blondelStatus === "ideal" ? "ok" : stairGeo.validation.blondelStatus === "acceptable" ? "warn" : "risk"}`}>
                      {stairGeo.validation.blondelStatus === "ideal"
                        ? COPY.blondelIdeal[lang]
                        : stairGeo.validation.blondelStatus === "acceptable"
                          ? COPY.blondelWarn[lang]
                          : COPY.blondelBad[lang]}
                    </span>
                  )}
                </div>
                {stairGeo && <StairPreviewSvg geo={stairGeo} units={units} />}
                {stairGeo && (
                  <div className="st8-kpis">
                    <div className="st8-kpi">
                      <small>{COPY.risersLabel[lang]}</small>
                      <b>{stairGeo.riserCount} × {stairGeo.riserHeightMm}mm</b>
                    </div>
                    <div className="st8-kpi">
                      <small>{COPY.pitchLabel[lang]}</small>
                      <b>{stairGeo.validation.pitchDeg}°</b>
                    </div>
                    <div className="st8-kpi">
                      <small>{COPY.headroomLabel[lang]}</small>
                      <b>{fmtRoomLen(stairGeo.validation.headroomM, units)}</b>
                    </div>
                    <div className="st8-kpi">
                      <small>{COPY.footprintLabel[lang]}</small>
                      <b>{fmtArea(stairGeo.footprintAreaM2, units)}</b>
                    </div>
                  </div>
                )}
                {stairGeo && stairGeo.validation.issues.length > 0 && (
                  <ul className="st8-alerts">
                    {stairGeo.validation.issues.map((iss) => (
                      <li key={iss.id} className={`st8-lvl-${iss.level}`}>{iss.message[lang]}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="soft-card st8-card">
                <div className="cab-form-grid">
                  <label className="field">
                    <span>{COPY.stairKind[lang]}</span>
                    <select
                      value={stairLevel.stairSpec?.kind ?? "l_shaped"}
                      disabled={locked}
                      onChange={(e) => updateStair({ kind: e.target.value as StairSpec["kind"] })}
                    >
                      {STAIR_KINDS.map((k) => (
                        <option key={k} value={k}>{STAIR_KIND_LABEL[k][lang]}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{COPY.stairMat[lang]}</span>
                    <select
                      value={stairLevel.stairSpec?.material ?? "oak_steel"}
                      disabled={locked}
                      onChange={(e) => updateStair({ material: e.target.value as StairSpec["material"] })}
                    >
                      {STAIR_MATERIALS.map((m) => (
                        <option key={m} value={m}>{STAIR_MATERIAL_LABEL[m][lang]}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{COPY.stairWidth[lang]} ({inputUnit(units)})</span>
                    <input
                      type="number"
                      disabled={locked}
                      value={inputOf(stairLevel.stairSpec?.widthM ?? 1.0, units)}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0) updateStair({ widthM: Math.round(metresFrom(v, units) * 100) / 100 });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>{COPY.floorToFloor[lang]} ({inputUnit(units)})</span>
                    <input
                      type="number"
                      disabled={locked}
                      value={inputOf(stairLevel.stairSpec?.floorToFloorM ?? 3.0, units)}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0) updateStair({ floorToFloorM: Math.round(metresFrom(v, units) * 100) / 100 });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>{COPY.targetRiser[lang]}</span>
                    <input
                      type="number"
                      min={130}
                      max={220}
                      disabled={locked}
                      value={stairLevel.stairSpec?.targetRiserMm ?? 168}
                      onChange={(e) => updateStair({ targetRiserMm: Number(e.target.value) || 168 })}
                    />
                  </label>
                  <label className="field">
                    <span>{COPY.treadDepth[lang]}</span>
                    <input
                      type="number"
                      min={200}
                      max={360}
                      disabled={locked}
                      value={stairLevel.stairSpec?.treadDepthMm ?? 280}
                      onChange={(e) => updateStair({ treadDepthMm: Number(e.target.value) || 280 })}
                    />
                  </label>
                  {(stairLevel.stairSpec?.kind ?? "l_shaped") !== "straight" && (
                    <label className="field">
                      <span>{COPY.turnDir[lang]}</span>
                      <select
                        value={stairLevel.stairSpec?.turnDirection ?? "right"}
                        disabled={locked}
                        onChange={(e) => updateStair({ turnDirection: e.target.value as "left" | "right" })}
                      >
                        <option value="right">{COPY.turnRight[lang]}</option>
                        <option value="left">{COPY.turnLeft[lang]}</option>
                      </select>
                    </label>
                  )}
                </div>
                <label className="tiling-check">
                  <input
                    type="checkbox"
                    checked={stairLevel.stairSpec?.hasHandrail !== false}
                    disabled={locked}
                    onChange={(e) => updateStair({ hasHandrail: e.target.checked })}
                  />
                  <span>{COPY.handrail[lang]}</span>
                </label>

                {/* Vertical Riser Alignment Report */}
                <div className="st8-compliance">
                  <h5>{COPY.riserTitle[lang]}</h5>
                  <p className="small">{levelSummary.riserAlignment.summary[lang]}</p>
                  {levelSummary.riserAlignment.issues.length > 0 && (
                    <ul className="st8-alerts">
                      {levelSummary.riserAlignment.issues.map((r, i) => (
                        <li key={i} className={`st8-lvl-${r.severity === "ok" ? "info" : r.severity}`}>
                          {r.message[lang]}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default OpeningsLevelsPanel;
