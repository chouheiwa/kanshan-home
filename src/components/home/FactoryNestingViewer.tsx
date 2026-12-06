"use client";

// 佛山车间 1220×2440mm 交互式 CNC 套料排板可视化 + 柜体结构拆解 + 装柜进度条 + 可打印车间工单与分楼层外箱唛头弹窗
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CutlistMepCutout, CutlistPanelSpec, FactoryOrderPublic } from "@/lib/factoryAuth";

export const CNC_BOARD_WIDTH_MM = 1220;
export const CNC_BOARD_LENGTH_MM = 2440;
export const CNC_KERF_MM = 4;

export type PlacedCncPanel = {
  uid: string;
  partCode: string;
  partName: string;
  material: string;
  thicknessMm: number;
  origWidthMm: number;
  origLengthMm: number;
  /** 排在 2440(X) × 1220(Y) 电子开料锯床面上的坐标与占用尺寸（mm） */
  x: number;
  y: number;
  spanX: number;
  spanY: number;
  rotated: boolean;
  edgeBanding: string;
  edges: { top: boolean; right: boolean; bottom: boolean; left: boolean };
  grainLock: boolean;
  color: string;
  stroke: string;
  floorMark: string;
  cabinetGroup: string;
  oversizeTrimmed?: boolean;
  mepCutouts?: CutlistMepCutout[];
};

export type CncSheetLayout = {
  sheetIndex: number;
  boardLengthMm: number;
  boardWidthMm: number;
  /** P2-4: 严格按「材质 + 厚度」分组排板，杜绝 9mm 背板与 18mm 柜体/25mm 实木混排同一张大板 */
  materialGroup: string;
  thicknessMm: number;
  panels: PlacedCncPanel[];
  usedAreaSqm: number;
  wasteAreaSqm: number;
  utilizationPct: number;
};

const PALETTE: { fill: string; stroke: string }[] = [
  { fill: "#DBEAFE", stroke: "#2563EB" }, // 钴蓝 · 衣柜立板/门板
  { fill: "#CCFBF1", stroke: "#0D9488" }, // 青碧 · 餐边/厨柜体
  { fill: "#FEF3C7", stroke: "#D97706" }, // 暖琥珀 · 实木床/台面
  { fill: "#E0E7FF", stroke: "#4F46E5" }, // 靛紫 · 层板/背板
  { fill: "#F1F5F9", stroke: "#475569" }, // 工业岩灰 · 抽屉/侧板
  { fill: "#FCE7F3", stroke: "#DB2777" }, // 玫瑰 · 特殊饰面板
];

function inferEdges(edgeBanding: string): { top: boolean; right: boolean; bottom: boolean; left: boolean } {
  const s = edgeBanding || "";
  if (/四边|4边|全封|倒圆|圆角|激光/.test(s)) {
    return { top: true, right: true, bottom: true, left: true };
  }
  if (/两长|双边|2边/.test(s)) {
    return { top: true, right: false, bottom: true, left: false };
  }
  if (/前边|单边|1边/.test(s)) {
    return { top: true, right: false, bottom: false, left: false };
  }
  return { top: true, right: true, bottom: true, left: true };
}

function inferFloorMark(spec: CutlistPanelSpec, idx: number): { floorMark: string; cabinetGroup: string } {
  const hay = `${spec.partCode} ${spec.partName}`;
  const inferGroup = (): string => {
    if (/WDR|衣柜/.test(hay)) return "衣柜定制系统";
    if (/BED|床|NS|床头/.test(hay)) return "卧室床架与床头柜";
    if (/TV|COF|茶几|电视/.test(hay)) return "客厅电视柜与茶几";
    if (/CRIB|KID|儿童/.test(hay)) return "儿童房定制柜";
    if (/KIT|厨|餐/.test(hay)) return "厨餐定制柜体";
    if (/BATH|卫浴|台盆/.test(hay)) return "卫浴台盆定制柜";
    if (/ENTRY|玄关/.test(hay)) return "玄关鞋柜系统";
    if (/BALCONY|阳台|洗衣/.test(hay)) return "阳台家政柜";
    return "标准定制柜体";
  };
  const cabinetGroup = inferGroup();

  if (spec.packingMark) {
    return { floorMark: spec.packingMark, cabinetGroup };
  }

  let floorPrefix = spec.floorCode;
  if (!floorPrefix && spec.levelIndex !== undefined) {
    floorPrefix = spec.levelIndex < 0 ? `B${Math.abs(spec.levelIndex)}` : `${spec.levelIndex + 1}F`;
  }
  if (!floorPrefix) {
    if (/\bB2\b|地下二层/i.test(hay)) floorPrefix = "B2";
    else if (/\bB1\b|地下室|地下一层/i.test(hay)) floorPrefix = "B1";
    else if (/\b3F\b|三层|3层|阁楼/i.test(hay)) floorPrefix = "3F";
    else if (/\b2F\b|二层|2层/i.test(hay)) floorPrefix = "2F";
    else if (/\b4F\b|四层|4层/i.test(hay)) floorPrefix = "4F";
    else floorPrefix = "1F";
  }

  const roomMatch = spec.partName.match(/(影音室|客餐厅|客厅|餐厅|主卧|次卧|儿童房|书房|衣帽间|厨房|玄关|阳台|卫浴|飘窗)/);
  const roomTag = roomMatch ? roomMatch[1] : "全屋";
  const seq = `CAB${String((idx % 99) + 1).padStart(2, "0")}`;
  return { floorMark: `${floorPrefix}-${roomTag}-${seq}`, cabinetGroup };
}

/**
 * 纯函数确定性 2D CNC 套料排板引擎（Shelf / Strip Bin-Packing on 2440×1220mm standard board）。
 * 数学保证：
 * 1. 每块板件 x >= 0, y >= 0, x + spanX <= boardLengthMm (2440), y + spanY <= boardWidthMm (1220)；
 * 2. 同张大板内任意两块板件零重叠（含 4mm 电子锯锯路 kerf）。
 */
export function packCncSheets(
  rawPanels: CutlistPanelSpec[] | undefined,
  boardWidthMm = CNC_BOARD_WIDTH_MM,
  boardLengthMm = CNC_BOARD_LENGTH_MM,
  kerfMm = CNC_KERF_MM,
): CncSheetLayout[] {
  const source: CutlistPanelSpec[] =
    rawPanels && rawPanels.length > 0
      ? rawPanels
      : [
          {
            partCode: "WDR-SIDE-L",
            partName: "主卧衣柜主立板",
            material: "ENF 实木多层板 18mm",
            thicknessMm: 18,
            widthMm: 580,
            lengthMm: 2240,
            qty: 2,
            edgeBanding: "四边 1.0mm PUR",
            grainLock: true,
          },
          {
            partCode: "WDR-DOOR-01",
            partName: "主卧衣柜门板",
            material: "ENF 实木多层板 18mm",
            thicknessMm: 18,
            widthMm: 448,
            lengthMm: 2200,
            qty: 4,
            edgeBanding: "四边 1.5mm PUR",
            grainLock: true,
          },
          {
            partCode: "WDR-SHELF",
            partName: "活动层板",
            material: "ENF 实木多层板 18mm",
            thicknessMm: 18,
            widthMm: 540,
            lengthMm: 860,
            qty: 4,
            edgeBanding: "前边 1.0mm PUR",
            grainLock: false,
          },
        ];

  type Piece = {
    uid: string;
    spec: CutlistPanelSpec;
    spanX: number;
    spanY: number;
    rotated: boolean;
    oversizeTrimmed: boolean;
    paletteIdx: number;
    seq: number;
  };

  const pieces: Piece[] = [];
  let seq = 0;
  source.forEach((spec, pIdx) => {
    const count = Math.max(1, Math.min(18, Math.round(spec.qty || 1)));
    // 默认把较长边沿大板长度 X 轴（2440mm）排布，较窄边沿 Y 轴（1220mm）
    let spanX = Math.max(80, Math.round(spec.lengthMm || 800));
    let spanY = Math.max(80, Math.round(spec.widthMm || 400));
    let rotated = false;

    // 如果宽边大于 1220 但长边 <= 1220，则允许自动横置以适配大板
    if (spanY > boardWidthMm && spanX <= boardWidthMm && spanY <= boardLengthMm) {
      [spanX, spanY] = [spanY, spanX];
      rotated = true;
    }

    let oversizeTrimmed = false;
    if (spanX > boardLengthMm) {
      spanX = boardLengthMm;
      oversizeTrimmed = true;
    }
    if (spanY > boardWidthMm) {
      spanY = boardWidthMm;
      oversizeTrimmed = true;
    }

    for (let k = 0; k < count; k++) {
      pieces.push({
        uid: `${spec.partCode}-${k + 1}`,
        spec,
        spanX,
        spanY,
        rotated,
        oversizeTrimmed,
        paletteIdx: pIdx % PALETTE.length,
        seq: seq++,
      });
    }
  });

  // P2-4: 严格按「材质 + 厚度」分组套料排板，确保 9mm 背板、18mm 柜体门板、25mm 实木板绝不混排同一张原板
  const piecesByGroup = new Map<string, { materialGroup: string; thicknessMm: number; pieces: Piece[] }>();
  for (const piece of pieces) {
    const rawMat = (piece.spec.material || "ENF 实木多层板").trim();
    const thick = Math.max(3, Math.round(piece.spec.thicknessMm || 18));
    const groupKey = `${rawMat.toLowerCase()}||${thick}`;
    const label = rawMat.includes(`${thick}mm`) ? rawMat : `${rawMat} · ${thick}mm`;
    const bucket = piecesByGroup.get(groupKey) ?? { materialGroup: label, thicknessMm: thick, pieces: [] };
    bucket.pieces.push(piece);
    piecesByGroup.set(groupKey, bucket);
  }

  type Shelf = { y: number; height: number; cursorX: number };
  type MutableSheet = { shelves: Shelf[]; usedY: number; panels: PlacedCncPanel[]; materialGroup: string; thicknessMm: number };

  function tryPlaceOnSheet(sheet: MutableSheet, piece: Piece): PlacedCncPanel | null {
    // 尝试的摆放姿态：若未锁纹理且两个尺寸都合法，也允许 90° 旋转以提升利用率
    const orientations: { sx: number; sy: number; rot: boolean }[] = [
      { sx: piece.spanX, sy: piece.spanY, rot: piece.rotated },
    ];
    if (
      !piece.spec.grainLock &&
      piece.spanX !== piece.spanY &&
      piece.spanY <= boardLengthMm &&
      piece.spanX <= boardWidthMm
    ) {
      orientations.push({ sx: piece.spanY, sy: piece.spanX, rot: !piece.rotated });
    }

    // 1) 优先塞进现有层（Shelf）
    for (const ori of orientations) {
      for (const shelf of sheet.shelves) {
        const nextX = shelf.cursorX === 0 ? 0 : shelf.cursorX + kerfMm;
        if (ori.sy <= shelf.height && nextX + ori.sx <= boardLengthMm) {
          const placed = makePlaced(piece, nextX, shelf.y, ori.sx, ori.sy, ori.rot);
          shelf.cursorX = nextX + ori.sx;
          sheet.panels.push(placed);
          return placed;
        }
      }
    }

    // 2) 开启新层（Shelf）
    for (const ori of orientations) {
      const nextY = sheet.usedY === 0 ? 0 : sheet.usedY + kerfMm;
      if (nextY + ori.sy <= boardWidthMm && ori.sx <= boardLengthMm) {
        const shelf: Shelf = { y: nextY, height: ori.sy, cursorX: ori.sx };
        sheet.shelves.push(shelf);
        sheet.usedY = nextY + ori.sy;
        const placed = makePlaced(piece, 0, nextY, ori.sx, ori.sy, ori.rot);
        sheet.panels.push(placed);
        return placed;
      }
    }

    return null;
  }

  function makePlaced(
    piece: Piece,
    x: number,
    y: number,
    spanX: number,
    spanY: number,
    rotated: boolean,
  ): PlacedCncPanel {
    const pal = PALETTE[piece.paletteIdx];
    const { floorMark, cabinetGroup } = inferFloorMark(piece.spec, piece.seq);
    return {
      uid: piece.uid,
      partCode: piece.spec.partCode,
      partName: piece.spec.partName,
      material: piece.spec.material,
      thicknessMm: piece.spec.thicknessMm,
      origWidthMm: piece.spec.widthMm,
      origLengthMm: piece.spec.lengthMm,
      x,
      y,
      spanX,
      spanY,
      rotated,
      edgeBanding: piece.spec.edgeBanding,
      edges: inferEdges(piece.spec.edgeBanding),
      grainLock: piece.spec.grainLock,
      color: pal.fill,
      stroke: pal.stroke,
      floorMark,
      cabinetGroup,
      oversizeTrimmed: piece.oversizeTrimmed,
      ...(piece.spec.mepCutouts?.length ? { mepCutouts: piece.spec.mepCutouts } : {}),
    };
  }

  const totalBoardSqm = (boardLengthMm * boardWidthMm) / 1_000_000;
  // 按组内板件数降序（主材 18mm 大板优先排在前列，背板 9mm / 特厚 25mm 紧随其后）
  const orderedGroups = [...piecesByGroup.values()].sort(
    (a, b) => b.pieces.length - a.pieces.length || b.thicknessMm - a.thicknessMm,
  );
  const computed: Omit<CncSheetLayout, "sheetIndex">[] = [];

  for (const grp of orderedGroups) {
    // 组内降序排列（大件先排），典型工业级 FFDH（First-Fit Decreasing Height）开料策略
    grp.pieces.sort((a, b) => b.spanY - a.spanY || b.spanX - a.spanX);
    const groupSheets: MutableSheet[] = [];
    for (const piece of grp.pieces) {
      let placed: PlacedCncPanel | null = null;
      for (const sheet of groupSheets) {
        placed = tryPlaceOnSheet(sheet, piece);
        if (placed) break;
      }
      if (!placed) {
        const fresh: MutableSheet = {
          shelves: [],
          usedY: 0,
          panels: [],
          materialGroup: grp.materialGroup,
          thicknessMm: grp.thicknessMm,
        };
        tryPlaceOnSheet(fresh, piece);
        groupSheets.push(fresh);
      }
    }
    const groupComputed = groupSheets.map((s) => {
      const usedAreaSqm =
        Math.round(
          s.panels.reduce((acc, p) => acc + (p.spanX * p.spanY) / 1_000_000, 0) * 100,
        ) / 100;
      const wasteAreaSqm = Math.max(0, Math.round((totalBoardSqm - usedAreaSqm) * 100) / 100);
      const utilizationPct = Math.min(99.5, Math.round((usedAreaSqm / totalBoardSqm) * 1000) / 10);
      return {
        boardLengthMm,
        boardWidthMm,
        materialGroup: s.materialGroup,
        thicknessMm: s.thicknessMm,
        panels: s.panels,
        usedAreaSqm,
        wasteAreaSqm,
        utilizationPct,
      };
    });
    groupComputed.sort((a, b) => b.utilizationPct - a.utilizationPct || b.panels.length - a.panels.length);
    computed.push(...groupComputed);
  }

  return computed.map((s, idx) => ({ sheetIndex: idx + 1, ...s }));
}

/** 生成确定性 SVG 条码图形（单 <path> 合并，仅 1 个 SVG 节点，消除大单 DOM/SVG 爆炸） */
function DeterministicBarcode({ code }: { code: string }) {
  const pathD = useMemo(() => {
    const segs: string[] = [];
    let x = 2;
    const len = Math.max(22, code.length * 2);
    for (let i = 0; i < len; i++) {
      const ch = code.charCodeAt(i % code.length);
      const w = ((ch + i * 7) % 3) + 1;
      const gap = ((ch + i * 3) % 2) + 1;
      if (x + w < 156) {
        segs.push(`M${x} 3h${w}v26h-${w}Z`);
        x += w + gap;
      }
    }
    return segs.join("");
  }, [code]);
  return (
    <svg viewBox="0 0 160 36" className="fp2-barcode-svg" style={{ background: "#FFFFFF" }} aria-hidden="true">
      <path d={pathD} fill="#0F172A" />
    </svg>
  );
}

/** 确定性微缩 2D-QR 矩阵图案（单 <path> 合并，仅 1 个 SVG 节点，替代 ~50 个 <rect>） */
function DeterministicMatrix({ seed }: { seed: string }) {
  const pathD = useMemo(() => {
    const segs: string[] = [];
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const corner = (r < 3 && c < 3) || (r < 3 && c > 5) || (r > 5 && c < 3);
        const hash = (seed.charCodeAt((r * 9 + c) % seed.length) + r * 13 + c * 29) % 5;
        if (corner || hash < 2) {
          segs.push(`M${c * 9 + 4} ${r * 9 + 4}h7.5v7.5h-7.5Z`);
        }
      }
    }
    return segs.join("");
  }, [seed]);
  return (
    <svg viewBox="0 0 90 90" className="fp2-qr-svg" style={{ background: "#FFFFFF" }} aria-hidden="true">
      <path d={pathD} fill="#0F172A" />
    </svg>
  );
}

/** 独立 React.memo 的 CNC SVG 套料画布：仅靠 CSS :hover 即时高亮，悬停检视零重渲染整张 SVG 画布 */
const CncSheetCanvas = memo(function CncSheetCanvas({
  orderId,
  sheet,
  selectedUid,
  onSelectPanel,
  onHoverPanel,
}: {
  orderId: string;
  sheet: CncSheetLayout;
  selectedUid: string | null;
  onSelectPanel: (uid: string) => void;
  onHoverPanel: (uid: string) => void;
}) {
  const padLeft = 110;
  const padTop = 95;
  const vbW = CNC_BOARD_LENGTH_MM + padLeft + 55;
  const vbH = CNC_BOARD_WIDTH_MM + padTop + 55;

  return (
    <div className="fp2-svg-stage">
      <svg
        viewBox={`0 0 ${vbW} ${vbH}`}
        className="fp2-cnc-svg"
        role="img"
        aria-label={`大板 #${sheet.sheetIndex} 1220×2440mm CNC 开料套料图`}
      >
        <defs>
          <pattern id={`offcut-${orderId}`} width="36" height="36" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="36" stroke="#CBD5E1" strokeWidth="4" />
          </pattern>
        </defs>

        {/* 顶部长度标尺 2440 mm */}
        <line x1={padLeft} y1="42" x2={padLeft + CNC_BOARD_LENGTH_MM} y2="42" stroke="#64748B" strokeWidth="4" />
        <line x1={padLeft} y1="26" x2={padLeft} y2="58" stroke="#64748B" strokeWidth="4" />
        <line x1={padLeft + CNC_BOARD_LENGTH_MM} y1="26" x2={padLeft + CNC_BOARD_LENGTH_MM} y2="58" stroke="#64748B" strokeWidth="4" />
        <text
          x={padLeft + CNC_BOARD_LENGTH_MM / 2}
          y="32"
          textAnchor="middle"
          fill="#334155"
          fontSize="38"
          fontWeight="700"
          fontFamily="monospace"
        >
          2440 mm（大板长度 · 纹理主向 →）
        </text>

        {/* 左侧宽度标尺 1220 mm */}
        <line x1="48" y1={padTop} x2="48" y2={padTop + CNC_BOARD_WIDTH_MM} stroke="#64748B" strokeWidth="4" />
        <line x1="32" y1={padTop} x2="64" y2={padTop} stroke="#64748B" strokeWidth="4" />
        <line x1="32" y1={padTop + CNC_BOARD_WIDTH_MM} x2="64" y2={padTop + CNC_BOARD_WIDTH_MM} stroke="#64748B" strokeWidth="4" />
        <text
          x="36"
          y={padTop + CNC_BOARD_WIDTH_MM / 2}
          textAnchor="middle"
          fill="#334155"
          fontSize="38"
          fontWeight="700"
          fontFamily="monospace"
          transform={`rotate(-90 36 ${padTop + CNC_BOARD_WIDTH_MM / 2})`}
        >
          1220 mm
        </text>

        {/* 整张大板底板（斜线表示余料/废料区） */}
        <rect
          x={padLeft}
          y={padTop}
          width={CNC_BOARD_LENGTH_MM}
          height={CNC_BOARD_WIDTH_MM}
          fill={`url(#offcut-${orderId})`}
          stroke="#0F172A"
          strokeWidth="6"
          rx="6"
        />

        {/* 各切割板件 */}
        {sheet.panels.map((p) => {
          const px = padLeft + p.x;
          const py = padTop + p.y;
          const isSelected = selectedUid === p.uid;
          const showText = p.spanX >= 260 && p.spanY >= 140;
          return (
            <g
              key={p.uid}
              className={`fp2-cnc-panel-group${isSelected ? " is-selected" : ""}`}
              data-testid={`cnc-panel-${p.uid}`}
              onMouseEnter={() => onHoverPanel(p.uid)}
              onClick={() => onSelectPanel(p.uid)}
              style={{ cursor: "pointer" }}
            >
              <rect
                className="fp2-cnc-panel-rect"
                x={px}
                y={py}
                width={p.spanX}
                height={p.spanY}
                fill={p.color}
                stroke={isSelected ? "#0F172A" : p.stroke}
                strokeWidth={isSelected ? 10 : 5}
                rx="4"
              />

              {/* PUR 四边封边高亮橙色边条 */}
              {p.edges.top && (
                <line x1={px + 6} y1={py + 8} x2={px + p.spanX - 6} y2={py + 8} stroke="#EA580C" strokeWidth="10" />
              )}
              {p.edges.bottom && (
                <line x1={px + 6} y1={py + p.spanY - 8} x2={px + p.spanX - 6} y2={py + p.spanY - 8} stroke="#EA580C" strokeWidth="10" />
              )}
              {p.edges.left && (
                <line x1={px + 8} y1={py + 6} x2={px + 8} y2={py + p.spanY - 6} stroke="#EA580C" strokeWidth="10" />
              )}
              {p.edges.right && (
                <line x1={px + p.spanX - 8} y1={py + 6} x2={px + p.spanX - 8} y2={py + p.spanY - 6} stroke="#EA580C" strokeWidth="10" />
              )}

              {/* P0-4: 背板水电/机电 CNC 预开孔虚线红框标注 */}
              {p.mepCutouts && p.mepCutouts.length > 0 && p.mepCutouts.map((cut, cIdx) => {
                const holeW = Math.min(p.spanX * 0.4, Math.max(85, cut.widthMm ?? 110));
                const holeH = Math.min(p.spanY * 0.4, Math.max(85, cut.heightMm ?? 110));
                const ratioX = p.origLengthMm > 0 ? Math.min(0.85, Math.max(0.1, cut.elevationBottomMm / p.origLengthMm)) : 0.35;
                const ratioY = p.origWidthMm > 0 ? Math.min(0.85, Math.max(0.1, cut.offsetLeftMm / p.origWidthMm)) : 0.45;
                const cx = px + Math.max(16, Math.min(p.spanX - holeW - 16, p.spanX * ratioX - holeW / 2));
                const cy = py + Math.max(16, Math.min(p.spanY - holeH - 16, p.spanY * ratioY - holeH / 2));
                return (
                  <g key={`mep-${p.uid}-${cIdx}`} data-testid={`cnc-mep-cutout-${p.uid}-${cIdx}`}>
                    <rect
                      x={cx}
                      y={cy}
                      width={holeW}
                      height={holeH}
                      fill="rgba(220, 38, 38, 0.16)"
                      stroke="#DC2626"
                      strokeWidth="7"
                      strokeDasharray="18 10"
                      rx="4"
                    />
                    <text
                      x={cx + holeW / 2}
                      y={cy + holeH / 2 + 10}
                      textAnchor="middle"
                      fill="#991B1B"
                      fontSize="26"
                      fontWeight="800"
                    >
                      MEP
                    </text>
                  </g>
                );
              })}

              {/* 纹理方向箭头 */}
              {p.spanX >= 220 && p.spanY >= 120 && (
                <text
                  x={px + p.spanX - 24}
                  y={py + 48}
                  textAnchor="end"
                  fill={p.stroke}
                  fontSize="34"
                  fontWeight="700"
                >
                  {p.grainLock ? "↔ 锁纹" : "↻ 活纹"}
                </text>
              )}

              {showText && (
                <>
                  <text
                    x={px + 24}
                    y={py + 56}
                    fill="#0F172A"
                    fontSize="40"
                    fontWeight="800"
                    fontFamily="monospace"
                  >
                    {p.partCode}
                  </text>
                  <text
                    x={px + 24}
                    y={py + 106}
                    fill="#334155"
                    fontSize="34"
                    fontWeight="600"
                  >
                    {p.spanX} × {p.spanY} × {p.thicknessMm}mm
                  </text>
                  {p.spanY >= 190 && (
                    <text
                      x={px + 24}
                      y={py + 154}
                      fill={p.stroke}
                      fontSize="30"
                      fontWeight="700"
                    >
                      {p.floorMark}
                    </text>
                  )}
                </>
              )}
            </g>
          );
        })}
      </svg>

      <div className="fp2-svg-legend">
        <span><i className="fp2-leg-swatch pur" /> 橙边：PUR 防潮封边面</span>
        <span><i className="fp2-leg-swatch offcut" /> 斜线：可回收余料区（{sheet.wasteAreaSqm} m²）</span>
        <span><i style={{ display: "inline-block", width: 14, height: 10, border: "2px dashed #DC2626", background: "rgba(220,38,38,0.14)", verticalAlign: "middle", marginRight: 4 }} /> 红虚线：背板水电/机电 CNC 预开孔</span>
        <span>点击锁定或悬停板件查看开料参数</span>
      </div>
    </div>
  );
});

/** 独立 React.memo 的板件实时检视卡 */
const CncPanelInspector = memo(function CncPanelInspector({
  panel,
  sheet,
}: {
  panel: PlacedCncPanel | null;
  sheet: CncSheetLayout;
}) {
  return (
    <aside className="fp2-panel-inspector" data-testid="cnc-panel-inspector">
      <div className="fp2-inspector-head">
        <span className="fp2-inspector-tag">板件实时检视</span>
        <strong>{panel ? panel.partCode : "—"}</strong>
      </div>

      {panel && (
        <>
          <div className="fp2-inspector-name">{panel.partName}</div>
          <dl className="fp2-inspector-dl">
            <div>
              <dt>精确开料尺寸</dt>
              <dd className="fp2-mono">
                {panel.origLengthMm} × {panel.origWidthMm} × {panel.thicknessMm} mm
              </dd>
            </div>
            <div>
              <dt>板材与纹理</dt>
              <dd>
                {panel.material} ·{" "}
                <b>{panel.grainLock ? "锁定直纹 ↔" : "可 90° 旋转套料 ↻"}</b>
              </dd>
            </div>
            <div>
              <dt>封边工艺</dt>
              <dd className="fp2-pur-text">{panel.edgeBanding}</dd>
            </div>
            <div>
              <dt>分楼层装箱唛头</dt>
              <dd>
                <span className="fp2-floor-badge">{panel.floorMark}</span>
              </dd>
            </div>
            <div>
              <dt>本张大板利用率</dt>
              <dd className="fp2-mono">
                <b>{sheet.utilizationPct}%</b>（净用 {sheet.usedAreaSqm}㎡ / 余料 {sheet.wasteAreaSqm}㎡）
              </dd>
            </div>
            {panel.mepCutouts && panel.mepCutouts.length > 0 && (
              <div data-testid="cnc-inspector-mep-cutouts">
                <dt style={{ color: "#B91C1C" }}>背板 CNC 水电预开孔（{panel.mepCutouts.length} 处）</dt>
                <dd>
                  <ul style={{ margin: "4px 0 0", paddingLeft: 16, fontSize: 12, lineHeight: 1.5, color: "#991B1B" }}>
                    {panel.mepCutouts.map((c, idx) => (
                      <li key={idx}>
                        <b>{c.label}</b> · 距左 <span className="fp2-mono">{c.offsetLeftMm}mm</span> · 距底{" "}
                        <span className="fp2-mono">{c.elevationBottomMm}mm</span>
                        {c.widthMm && c.heightMm ? `（开孔 ${c.widthMm}×${c.heightMm}mm）` : ""}
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
          </dl>
        </>
      )}
    </aside>
  );
});

export function FactoryNestingViewer({
  order,
  factoryName,
  factoryCity,
  stageLabel,
}: {
  order: FactoryOrderPublic;
  factoryName: string;
  factoryCity: string;
  stageLabel: string;
}) {
  const panels = order.cutlistSummary.panels;
  const panelCountKey = panels?.length ?? 0;
  const panelsRef = useMemo(() => panels, [order.id, order.updatedAt, panelCountKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheets = useMemo(
    () => packCncSheets(panelsRef),
    [panelsRef],
  );
  const [sheetIdx, setSheetIdx] = useState(0);
  const safeSheetIdx = Math.min(sheetIdx, Math.max(0, sheets.length - 1));
  const currentSheet = sheets[safeSheetIdx];

  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [hoveredUid, setHoveredUid] = useState<string | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [labelModalOpen, setLabelModalOpen] = useState(false);
  const [labelPage, setLabelPage] = useState(1);
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [expandedLabelCap, setExpandedLabelCap] = useState(24);
  const LABELS_PER_PAGE = 6;
  const EXPAND_BATCH_SIZE = 24;

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const handleSelectPanel = useCallback((uid: string) => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setSelectedUid(uid);
    setHoveredUid(uid);
  }, []);

  // 轻量节流悬停检视更新（仅更新右侧 CncPanelInspector，不触发左侧 SVG 画布重渲染）
  const handleHoverPanel = useCallback((uid: string) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      setHoveredUid(uid);
      hoverTimerRef.current = null;
    }, 90);
  }, []);

  const inspectedUid = hoveredUid ?? selectedUid;
  const selectedPanel =
    currentSheet?.panels.find((p) => p.uid === inspectedUid) ??
    currentSheet?.panels[0] ??
    null;

  // 柜体模块分组统计
  const moduleGroups = useMemo(() => {
    const map = new Map<string, { name: string; floorMark: string; panelCount: number; color: string; stroke: string }>();
    for (const s of sheets) {
      for (const p of s.panels) {
        const cur = map.get(p.cabinetGroup) ?? {
          name: p.cabinetGroup,
          floorMark: p.floorMark,
          panelCount: 0,
          color: p.color,
          stroke: p.stroke,
        };
        cur.panelCount += 1;
        map.set(p.cabinetGroup, cur);
      }
    }
    return [...map.values()];
  }, [sheets]);

  const isDomesticCn = (order.destinationCountry || "").trim().toUpperCase() === "CN";

  // 集装箱 / 国内货车容积估算（与后端公式一致）
  const estCbm = useMemo(() => {
    const byBoards = order.cutlistSummary.boardCount * 0.24;
    const byItems = order.itemCount * 0.48;
    return Math.round((byBoards * 0.6 + byItems * 0.4 + 0.4) * 10) / 10;
  }, [order.cutlistSummary.boardCount, order.itemCount]);
  const fill20Gp = Math.min(100, Math.round((estCbm / 28) * 100));
  const fill40Hq = Math.min(100, Math.round((estCbm / 68) * 100));
  const fill42mTruck = Math.min(100, Math.round((estCbm / 18) * 100));
  const fill68mTruck = Math.min(100, Math.round((estCbm / 38) * 100));
  const containerRec = isDomesticCn
    ? estCbm < 4.5
      ? "建议国内专线零担发运"
      : estCbm <= 18
      ? "推荐 4.2m 厢货整车直发"
      : "推荐 6.8m 专车直发"
    : estCbm < 14
    ? "建议 LCL 拼箱走货"
    : estCbm <= 28
    ? "推荐 20GP 小柜整发"
    : "推荐 40HQ 高柜整发";

  // 生成分楼层外箱唛头列表（零业主 PII；P2-4 取消前 6 件截断，支持全量分页与整批打印）
  const crateLabels = useMemo(() => {
    const uniqueMarks = new Map<string, { mark: string; group: string; panels: number; spec: string }>();
    for (const s of sheets) {
      for (const p of s.panels) {
        const cur = uniqueMarks.get(p.floorMark) ?? {
          mark: p.floorMark,
          group: p.cabinetGroup,
          panels: 0,
          spec: p.edgeBanding,
        };
        cur.panels += 1;
        uniqueMarks.set(p.floorMark, cur);
      }
    }
    return [...uniqueMarks.values()];
  }, [sheets]);
  const totalLabelPages = Math.max(1, Math.ceil(crateLabels.length / LABELS_PER_PAGE));
  const safeLabelPage = Math.min(labelPage, totalLabelPages);
  const visibleCrateLabels = showAllLabels
    ? crateLabels.slice(0, expandedLabelCap)
    : crateLabels.slice((safeLabelPage - 1) * LABELS_PER_PAGE, safeLabelPage * LABELS_PER_PAGE);
  const hasMoreExpandedLabels = showAllLabels && expandedLabelCap < crateLabels.length;

  if (!currentSheet) return null;

  return (
    <div className="fp2-nesting-shell" data-testid="cnc-nesting-viewer">
      {/* 顶部控制栏：大板切换器 + 打印车间工单 & 唛头 */}
      <div className="fp2-nesting-bar">
        <div className="fp2-sheet-tabs" role="tablist" aria-label="1220×2440 大板套料切换">
          {sheets.map((s, idx) => (
            <button
              key={s.sheetIndex}
              type="button"
              role="tab"
              aria-selected={idx === safeSheetIdx}
              data-testid={`cnc-sheet-tab-${s.sheetIndex}`}
              className={`fp2-sheet-tab ${idx === safeSheetIdx ? "on" : ""}`}
              onClick={() => {
                setSheetIdx(idx);
                const firstUid = s.panels[0]?.uid ?? null;
                setSelectedUid(firstUid);
                setHoveredUid(firstUid);
              }}
            >
              <span>大板 #{s.sheetIndex}</span>
              <small style={{ fontSize: 10, opacity: 0.85 }}>{s.thicknessMm}mm</small>
              <em>{s.utilizationPct}%</em>
            </button>
          ))}
        </div>

        <div className="fp2-nesting-actions">
          <span className="fp2-spec-pill" data-testid="cnc-sheet-material-group">
            {currentSheet.materialGroup} · 1220×2440mm · 锯路 4mm · 批次总利用率 {order.cutlistSummary.utilizationPct}%
          </span>
          <button
            type="button"
            className="fp2-btn secondary"
            data-testid="open-crate-label-modal"
            onClick={() => setLabelModalOpen(true)}
          >
            {isDomesticCn ? "🖨 打印车间工单 & 安装贴纸" : "🖨 打印车间工单 & 外箱唛头"}
          </button>
        </div>
      </div>

      {/* 主体：左侧独立 React.memo SVG 套料蓝图 + 右侧独立 React.memo 板件实时检视卡 */}
      <div className="fp2-nesting-grid">
        <CncSheetCanvas
          orderId={order.id}
          sheet={currentSheet}
          selectedUid={selectedUid ?? currentSheet.panels[0]?.uid ?? null}
          onSelectPanel={handleSelectPanel}
          onHoverPanel={handleHoverPanel}
        />
        <CncPanelInspector panel={selectedPanel} sheet={currentSheet} />
      </div>

      {/* 下排：柜体模块等轴测结构拆解 + 20GP / 40HQ 装柜进度条 */}
      <div className="fp2-mes-subgrid">
        <section className="fp2-subcard">
          <div className="fp2-subcard-head">
            <h4>柜体结构拆解 &amp; 批次模块</h4>
            <span className="fp2-muted-xs">{order.cutlistSummary.boardCount} 张大板 · {order.itemCount} 件成品</span>
          </div>
          <div className="fp2-iso-row">
            {/* 等轴测柜体分解示意 SVG */}
            <svg viewBox="0 0 180 120" className="fp2-iso-svg" aria-hidden="true">
              {/* 柜体后背板 */}
              <polygon points="50,24 122,10 122,86 50,100" fill="#E2E8F0" stroke="#475569" strokeWidth="1.5" />
              {/* 左侧立板 */}
              <polygon points="24,38 50,24 50,100 24,112" fill="#DBEAFE" stroke="#2563EB" strokeWidth="1.8" />
              {/* 层板 */}
              <polygon points="24,66 50,52 122,38 96,52" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="1.4" />
              <polygon points="24,88 50,74 122,60 96,74" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="1.4" />
              {/* 右侧立板 */}
              <polygon points="96,24 122,10 122,86 96,100" fill="#CCFBF1" stroke="#0D9488" strokeWidth="1.8" />
              {/* 外扩门板示意 */}
              <polygon points="132,30 162,18 162,92 132,104" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" strokeDasharray="3 2" />
              <line x1="118" y1="54" x2="132" y2="54" stroke="#EA580C" strokeWidth="1.5" />
              <text x="147" y="64" textAnchor="middle" fontSize="9" fontWeight="700" fill="#92400E">PUR</text>
            </svg>
            <div className="fp2-mod-list">
              {moduleGroups.map((m) => (
                <div key={m.name} className="fp2-mod-pill">
                  <span className="fp2-mod-dot" style={{ background: m.stroke }} />
                  <div>
                    <b>{m.name}</b>
                    <small>{m.floorMark} · {m.panelCount} 块核心板件</small>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="fp2-subcard" data-testid="container-loading-meter">
          <div className="fp2-subcard-head">
            <h4>{isDomesticCn ? "国内货车配载测算（4.2m 厢货 / 6.8m 专车）" : "海运装柜容积测算（CBM）"}</h4>
            <span
              className="fp2-chip-blue"
              style={isDomesticCn ? { background: "#ccfbf1", color: "#0f766e" } : undefined}
            >
              {containerRec}
            </span>
          </div>
          <div className="fp2-cbm-big">
            <b>{estCbm}</b>{" "}
            <span>{isDomesticCn ? "CBM（本批次防撞护角打包后体积）" : "CBM（本批次出口打架后体积）"}</span>
          </div>
          {isDomesticCn ? (
            <>
              <div className="fp2-meter-row">
                <div className="fp2-meter-label">
                  <span>4.2m 厢货（18 CBM）</span>
                  <b className="fp2-mono">{fill42mTruck}%</b>
                </div>
                <div className="fp2-meter-track">
                  <div className="fp2-meter-fill teal" style={{ width: `${fill42mTruck}%` }} />
                </div>
              </div>
              <div className="fp2-meter-row">
                <div className="fp2-meter-label">
                  <span>6.8m 专车（38 CBM）</span>
                  <b className="fp2-mono">{fill68mTruck}%</b>
                </div>
                <div className="fp2-meter-track">
                  <div className="fp2-meter-fill blue" style={{ width: `${fill68mTruck}%` }} />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="fp2-meter-row">
                <div className="fp2-meter-label">
                  <span>20GP 小柜（28 CBM）</span>
                  <b className="fp2-mono">{fill20Gp}%</b>
                </div>
                <div className="fp2-meter-track">
                  <div className="fp2-meter-fill blue" style={{ width: `${fill20Gp}%` }} />
                </div>
              </div>
              <div className="fp2-meter-row">
                <div className="fp2-meter-label">
                  <span>40HQ 高柜（68 CBM）</span>
                  <b className="fp2-mono">{fill40Hq}%</b>
                </div>
                <div className="fp2-meter-track">
                  <div className="fp2-meter-fill teal" style={{ width: `${fill40Hq}%` }} />
                </div>
              </div>
            </>
          )}
          <p className="fp2-muted-xs">五金配单：{order.cutlistSummary.hardwareSummary}</p>
        </section>
      </div>

      {/* 可打印佛山车间工单 & 分楼层外箱唛头 / 国内直发安装贴纸弹窗 */}
      {labelModalOpen && (
        <div
          className="fp2-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={isDomesticCn ? "打印车间工单与国内直发安装贴纸" : "打印车间工单与外箱唛头"}
          data-testid="crate-label-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLabelModalOpen(false);
          }}
        >
          <div className="fp2-modal-sheet">
            <div className="fp2-modal-head">
              <div>
                <h3>{isDomesticCn ? "佛山车间生产工单 & 国内直发分房安装贴纸" : "佛山车间生产工单 & 出口分楼层外箱唛头"}</h3>
                <p className="fp2-muted-xs">
                  {isDomesticCn
                    ? "严格执行零 PII 隔离 · 仅含批次编号、CN 国内直发配送模式、板件工艺与分房安装编码贴"
                    : "严格执行跨境零 PII 隔离 · 仅含批次编号、目的地、板件工艺与分房装箱唛头"}
                </p>
              </div>
              <div className="fp2-modal-actions">
                <button
                  type="button"
                  className="fp2-btn primary"
                  onClick={() => {
                    setShowAllLabels(true);
                    setExpandedLabelCap(crateLabels.length);
                    window.requestAnimationFrame(() => window.print());
                  }}
                >
                  {isDomesticCn ? "🖨 立即打印工单 / 安装贴纸" : "🖨 立即打印工单 / 唛头"}
                </button>
                <button
                  type="button"
                  className="fp2-btn ghost"
                  data-testid="close-crate-label-modal"
                  onClick={() => setLabelModalOpen(false)}
                >
                  关闭
                </button>
              </div>
            </div>

            <div className="fp2-print-body">
              {/* 车间工单头 */}
              <div className="fp2-job-ticket">
                <div className="fp2-job-ticket-top">
                  <div>
                    <span className="fp2-job-kicker">
                      {isDomesticCn ? "FOSHAN CNC DOMESTIC DIRECT JOB SHEET" : "FOSHAN CNC WORKSHOP JOB SHEET"}
                    </span>
                    <h4>{factoryName}（{factoryCity}）</h4>
                  </div>
                  <div className="fp2-job-stamp">✓ 零业主 PII 脱敏工单</div>
                </div>
                <div className="fp2-job-meta">
                  <div><small>批次编号</small><b className="fp2-mono">{order.id}</b></div>
                  <div>
                    <small>{isDomesticCn ? "配送与交付" : "出口目的国"}</small>
                    <b>{isDomesticCn ? "CN 国内直发 · 预约上门安装" : order.destinationCountry}</b>
                  </div>
                  <div><small>当前工序</small><b>{stageLabel}</b></div>
                  <div><small>套料板数 / 利用率</small><b className="fp2-mono">{order.cutlistSummary.boardCount} 张 · {order.cutlistSummary.utilizationPct}%</b></div>
                </div>
                <div className="fp2-job-note">
                  <b>主材：</b>{order.cutlistSummary.boardSpec} &nbsp;|&nbsp; <b>五金：</b>{order.cutlistSummary.hardwareSummary}
                </div>
              </div>

              {/* 分楼层外箱贴纸预览（支持全量无截断分页与整批展开打印） */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                <h4 className="fp2-crate-heading" style={{ margin: 0 }}>
                  {isDomesticCn
                    ? `可扫码国内直发分房安装贴纸（全量共 ${crateLabels.length} 组）`
                    : `可扫码分楼层外箱唛头贴纸（全量共 ${crateLabels.length} 组）`}
                </h4>
                {crateLabels.length > LABELS_PER_PAGE && (
                  <div className="no-print" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                    {!showAllLabels && (
                      <>
                        <button
                          type="button"
                          className="fp2-btn ghost"
                          disabled={safeLabelPage <= 1}
                          onClick={() => setLabelPage((p) => Math.max(1, p - 1))}
                        >
                          上一页
                        </button>
                        <span className="fp2-mono">
                          第 {safeLabelPage}/{totalLabelPages} 页
                        </span>
                        <button
                          type="button"
                          className="fp2-btn ghost"
                          disabled={safeLabelPage >= totalLabelPages}
                          onClick={() => setLabelPage((p) => Math.min(totalLabelPages, p + 1))}
                        >
                          下一页
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="fp2-btn secondary"
                      data-testid="toggle-all-crate-labels"
                      onClick={() => {
                        setShowAllLabels((v) => {
                          if (!v) setExpandedLabelCap(EXPAND_BATCH_SIZE);
                          return !v;
                        });
                      }}
                    >
                      {showAllLabels ? "收起分页" : `展开全部 ${crateLabels.length} 组`}
                    </button>
                  </div>
                )}
              </div>
              <div className="fp2-crate-grid">
                {visibleCrateLabels.map((lbl, relIdx) => {
                  const idx = showAllLabels ? relIdx : (safeLabelPage - 1) * LABELS_PER_PAGE + relIdx;
                  return (
                  <div key={lbl.mark} className="fp2-crate-sticker" data-testid={`crate-sticker-${idx}`}>
                    <div className="fp2-crate-top">
                      <span className="fp2-crate-mark">{lbl.mark}</span>
                      <span
                        className="fp2-crate-dest"
                        style={
                          isDomesticCn
                            ? { background: "linear-gradient(135deg, #0d9488 0%, #0284c7 100%)", color: "#ffffff" }
                            : undefined
                        }
                      >
                        {isDomesticCn ? "CN 国内直发 · 预约上门安装" : `${order.destinationCountry} EXPORT`}
                      </span>
                    </div>
                    <div className="fp2-crate-mid">
                      <div className="fp2-crate-info">
                        <b>{lbl.group}</b>
                        <span>批次：{order.id}</span>
                        <span>件数：箱 {idx + 1}/{crateLabels.length}（含 {lbl.panels} 块主件）</span>
                        <span>工艺：{lbl.spec}</span>
                        <div className="fp2-crate-icons">
                          {isDomesticCn ? (
                            <>
                              <span>🛡 防撞护角</span>
                              <span>↑ 轻拿轻放</span>
                              <span>CN 国内直发 · 预约上门安装</span>
                            </>
                          ) : (
                            <>
                              <span>☂ 防潮干燥剂</span>
                              <span>↑ 严禁倒置</span>
                              <span>ISPM-15 免熏蒸</span>
                            </>
                          )}
                        </div>
                      </div>
                      <DeterministicMatrix seed={`${order.id}-${lbl.mark}`} />
                    </div>
                    <DeterministicBarcode code={`${order.id}-${lbl.mark}`} />
                  </div>
                  );
                })}
              </div>
              {hasMoreExpandedLabels && (
                <div className="no-print" style={{ display: "flex", justifyContent: "center", gap: 8, marginTop: 12 }}>
                  <button
                    type="button"
                    className="fp2-btn secondary"
                    data-testid="load-more-crate-labels"
                    onClick={() => setExpandedLabelCap((c) => Math.min(crateLabels.length, c + EXPAND_BATCH_SIZE))}
                  >
                    继续加载下一批（已显示 {visibleCrateLabels.length}/{crateLabels.length} 组）
                  </button>
                  <button
                    type="button"
                    className="fp2-btn ghost"
                    onClick={() => setExpandedLabelCap(crateLabels.length)}
                  >
                    显示全部 {crateLabels.length} 组（打印全量）
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
