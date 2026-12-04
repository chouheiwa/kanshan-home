"use client";

// Stage 5: C-end Ceiling & Feature Wall Builder UI
// Pick room -> choose ceiling template, drop height, curtain box, LED cove, downlights -> style feature walls
// (wood slats / sintered stone / French molding / floating TV) -> live SVG ceiling/elevation preview + carpentry BOM.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CEILING_STYLE_LABEL,
  CURTAIN_BOX_LABEL,
  CURTAIN_BOX_MODES,
  FEATURE_WALL_BLURB,
  FEATURE_WALL_STYLES,
  FEATURE_WALL_STYLE_LABEL,
  FEATURE_WALL_SWATCHES,
  bestFeatureWallIndex,
  ceilingWallPlan,
  defaultCeilingWallSettings,
  defaultRoomCeilingConfig,
  fmtHeightM,
  fmtMm,
  type CeilingStyle,
  type CeilingWallSettings,
  type CurtainBoxMode,
  type FeatureWallConfig,
  type FeatureWallGeometry,
  type FeatureWallStyle,
  type RoomCeilingConfig,
  type RoomCeilingGeometry,
} from "@/lib/home/ceilingWall";
import { CeilingStyleGallery } from "./CeilingStyleGallery";
import { tr } from "@/lib/home/electric/labels";
import { electricalPlan } from "@/lib/home/electric/plan";
import { windowFor } from "@/lib/home/geometry";
import { plumbingPlan } from "@/lib/home/plumbing/plan";
import { polygonBounds } from "@/lib/home/tiling/geometry";
import type { CatalogItem, Design, Floorplan, I18n, Lang, Units } from "@/lib/home/types";
import { fmtArea, fmtRoomLen, unitsOf } from "@/lib/home/units";
import { wallIndex } from "@/lib/home/walls";
import { PanelHeader, SegmentedTabs, type PanelStatus } from "./PanelPrimitives";

const C = {
  panelTitle: tr("Ceiling & Feature Walls", "吊顶与背景墙造型", "吊頂與背景牆造型", "天井・アクセント壁"),
  panelSub: tr(
    "Set clear height, ceiling drop, curtain box & feature walls with live 3D preview.",
    "配吊顶样式、窗帘盒与电视/床头背景墙，实时校核净高并联动 3D。",
    "配吊頂樣式、窗簾盒與電視/床頭背景牆，即時校核淨高並聯動 3D。",
    "天井形状・カーテンボックス・アクセント壁を3D連動で設計します。",
  ),
  tabCeiling: tr("Ceiling builder", "顶面吊顶", "頂面吊頂", "天井デザイン"),
  tabFeature: tr("Feature walls", "背景墙造型", "背景牆造型", "アクセント壁"),
  tabBom: tr("Carpentry BOM", "木工算量清单", "木工算料清單", "造作BOM積算"),
  autoStyle: tr("Auto-style home", "一键精装顶墙", "一鍵精裝頂牆", "おまかせ提案"),
  slabHeight: tr("Slab height", "原始层高", "原始樓底", "構造天井高"),
  save: tr("Save ceiling & walls", "保存顶墙方案", "儲存頂牆方案", "設定を保存"),
  saving: tr("Saving…", "保存中…", "儲存緊…", "保存中…"),
  saved: tr("Saved", "已保存", "已儲存", "保存済み"),
  unsaved: tr("Unsaved changes", "有未保存更改", "有未儲存更改", "未保存の変更"),
  failed: tr("Could not save", "保存失败", "儲存失敗", "保存できませんでした"),
  clearOk: tr("Clear height OK", "净高舒适", "淨高舒適", "天井高OK"),
  clearWarn: tr("Low clear height (<2.40m)", "净高偏低 (<2.40m)", "淨高偏低 (<2.40m)", "天井低め (<2.40m)"),
  clearRisk: tr("Very low headroom (<2.20m)", "压抑预警 (<2.20m)", "壓迫預警 (<2.20m)", "圧迫感注意 (<2.20m)"),
  remainingClear: tr("Min clear height", "剩余最小净高", "剩餘最小淨高", "最小有効天井高"),
  ceilingStyle: tr("Ceiling style", "吊顶模板", "吊頂模板", "天井スタイル"),
  dropDepth: tr("Drop height", "下吊高度", "下吊高度", "下がり寸法"),
  acSoffit: tr("AC soffit drop", "中央空调风口下吊", "中央冷氣下吊", "空調下がり"),
  curtainBox: tr("Window curtain box", "窗帘盒", "窗簾盒", "カーテンボックス"),
  coveLed: tr("Recessed LED cove", "暗藏线性灯带", "暗藏線性燈帶", "間接照明LED"),
  downlights: tr("No-main-light downlights", "无主灯筒射灯数量", "無主燈筒射燈數量", "ダウンライト灯数"),
  moistureBoard: tr("Moisture-resistant board", "厨卫防潮绿石膏板", "廚衛防潮綠石膏板", "耐水石膏ボード"),
  noWindowHint: tr("No exterior window detected on this room.", "该房间未检测到外墙窗洞。", "呢間房未檢測到外牆窗洞。", "この部屋に外窓がありません。"),
  rcpTitle: tr("Reflected ceiling plan (RCP)", "顶面吊顶与灯位俯视图", "頂面吊頂與燈位俯視圖", "天井伏図（RCP）"),
  legendCove: tr("LED cove", "灯带槽", "燈帶槽", "間接LED"),
  legendCurtain: tr("Curtain box", "窗帘盒", "窗簾盒", "カーテンBOX"),
  legendDownlight: tr("Downlight", "筒射灯", "筒射燈", "ダウンライト"),
  addFeatureWall: tr("+ Add feature wall", "+ 添加背景墙", "+ 新增背景牆", "+ 壁面を追加"),
  removeFeatureWall: tr("Remove", "删除", "刪除", "削除"),
  noFeatureWalls: tr("No feature walls yet. Add a TV wall, headboard slat wall, or French molding accent wall.", "暂未配置背景墙。点击添加客厅电视墙、主卧木格栅或法式线框墙。", "暫未配置背景牆。點擊新增電視牆、床頭格柵或法式線框。", "アクセント壁が未設定です。テレビ壁やルーバー壁を追加してください。"),
  roomLabel: tr("Room", "所在房间", "所在房間", "部屋"),
  wallFace: tr("Wall face", "选择墙面", "選擇牆面", "壁面"),
  featureStyle: tr("Feature wall style", "背景墙造型", "背景牆造型", "壁面スタイル"),
  slatWidth: tr("Slat width", "格栅条宽", "格柵條寬", "ルーバー幅"),
  slatGap: tr("Slat gap", "格栅间距", "格柵間距", "ルーバー間隔"),
  accentColor: tr("Accent finish", "主饰面色板", "主飾面色板", "アクセントカラー"),
  floatingConsole: tr("Include floating TV console", "搭配悬浮电视地台", "搭配懸浮電視地台", "フロートTVボード付"),
  ledBacklight: tr("Hidden accent LED wash", "暗藏洗墙/地台灯带", "暗藏洗牆/地台燈帶", "間接バックライト"),
  elevTitle: tr("Wall elevation preview", "背景墙立面展开预览", "背景牆立面展開預覽", "壁面立面プレビュー"),
  openingsDeducted: tr("Openings deducted", "已自动扣减门窗", "已自動扣減門窗", "開口控除済"),
  slatsQty: tr("Wood slats", "木格栅", "木格柵", "木ルーバー"),
  panelArea: tr("Accent panels", "饰面板面积", "飾面板面積", "パネル面積"),
  moldingLen: tr("Molding trim", "石膏/PU 线框", "石膏/PU 線框", "モールディング"),
  socketCheck: tr("Socket & switch clearance", "水电插座避让检查", "水電插座避讓檢查", "コンセント干渉チェック"),
  noSockets: tr("No wall sockets/switches on this wall.", "这面墙暂无检测到水电插座点位。", "呢幅牆暫無水電插座點位。", "この壁面にコンセント等はありません。"),
  kpiGypsum: tr("Gypsum & keel", "石膏板 / 轻钢龙骨", "石膏板 / 輕鋼龍骨", "石膏ボード / LGS下地"),
  kpiLighting: tr("LED / Drivers / Lights", "灯带 / 变压器 / 射灯", "燈帶 / 火牛 / 射燈", "LED / 電源 / 照明"),
  kpiFeature: tr("Slats / Panels / Molding", "格栅 / 岩板 / 线框", "格柵 / 岩板 / 線框", "ルーバー / パネル / 枠"),
  kpiCost: tr("Est. carpentry range", "预估木工硬装区间", "預估木工硬裝區間", "造作工事目安"),
  colItem: tr("Item", "项目", "項目", "項目"),
  colQty: tr("Quantity", "工程量", "工程量", "数量"),
  colRange: tr("Est. cost range", "估算区间", "估算區間", "目安金額"),
  howCalc: tr("Deterministic BOM breakdown", "确定性算量说明", "確定性算量說明", "積算根拠"),
  mepClashTitle: tr("Overhead MEP & AC clearance check", "水电/风管机顶面下吊校核", "水電／風管機頂面下吊校核", "設備配管・空調下がり干渉チェック"),
  mepClashApply: tr("Auto-fit drop", "一键适配下吊", "一鍵適配下吊", "自動で下がり調整"),
  legendAcSoffit: tr("AC soffit", "空调风口边吊", "冷氣風口邊吊", "空調下がり"),
};

type SubTab = "ceiling" | "feature" | "bom";

type Props = {
  fp: Floorplan;
  design: Design;
  lang: Lang;
  catalog: Map<string, CatalogItem>;
  locked: boolean;
  focusRoomId?: string | null; // Stage 9: direct jump from 3D canvas selection
  focusSubTab?: "ceiling" | "feature" | null; // Stage 9
  isCeilingLookUpActive?: boolean;
  onToggleCeilingLookUp?: (roomId: string) => void;
  onSave: (ceilingWall: CeilingWallSettings) => Promise<boolean>;
  onPreview?: (ceilingWall: CeilingWallSettings) => void;
  /** 选中房间时联动 3D 平滑飞镜聚焦该房间 */
  onFocusRoom?: (roomId: string) => void;
};

function CeilingSvgPreview({
  room,
  units,
  lang,
}: {
  room: RoomCeilingGeometry;
  units: Units;
  lang: Lang;
}) {
  const b = polygonBounds(room.polygon);
  const pad = 0.55;
  const vbX = b.minX - pad;
  const vbY = b.minZ - pad;
  const vbW = Math.max(1.5, b.maxX - b.minX + pad * 2);
  const vbH = Math.max(1.5, b.maxZ - b.minZ + pad * 2);
  const pts = (poly: { x: number; z: number }[]) => poly.map((p) => `${p.x.toFixed(3)},${p.z.toFixed(3)}`).join(" ");

  return (
    <svg
      className="cw-svg"
      viewBox={`${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`}
      role="img"
      aria-label={C.rcpTitle[lang]}
    >
      {/* Outer room slab */}
      <polygon
        points={pts(room.polygon)}
        fill={room.config.style === "flat" ? "#f4f1ea" : "#e9e3d7"}
        stroke="#5a5248"
        strokeWidth={0.045}
      />
      {/* Inner recessed / floating ceiling zone */}
      {room.innerPolygon.length >= 3 && (
        <polygon
          points={pts(room.innerPolygon)}
          fill={room.config.style === "suspended" ? "#faf8f3" : "#fcfaf6"}
          stroke={room.config.style === "double_eyelid" ? "#9b8e7b" : "#787066"}
          strokeWidth={0.025}
          strokeDasharray={room.config.style === "double_eyelid" ? "0.08 0.04" : undefined}
        />
      )}
      {/* Recessed LED cove glow */}
      {room.coveSegments.map((seg, idx) => (
        <line
          key={`cove-${idx}`}
          x1={seg.a.x}
          y1={seg.a.z}
          x2={seg.b.x}
          y2={seg.b.z}
          stroke="#f59e0b"
          strokeWidth={0.045}
          strokeLinecap="round"
        />
      ))}
      {/* Window-wall curtain box pocket */}
      {room.curtainBox && (() => {
        const cb = room.curtainBox;
        const d = cb.depthMm / 1000;
        const poly = [
          cb.a,
          cb.b,
          { x: cb.b.x + cb.inward.x * d, z: cb.b.z + cb.inward.z * d },
          { x: cb.a.x + cb.inward.x * d, z: cb.a.z + cb.inward.z * d },
        ];
        return (
          <polygon
            points={pts(poly)}
            fill="rgba(37, 99, 235, 0.2)"
            stroke="#2563eb"
            strokeWidth={0.03}
          />
        );
      })()}
      {/* Local AC soffit box & linear diffuser grille */}
      {room.acSoffit && (() => {
        const sf = room.acSoffit;
        const poly = [
          sf.a,
          sf.b,
          { x: sf.b.x + sf.inward.x * sf.depthM, z: sf.b.z + sf.inward.z * sf.depthM },
          { x: sf.a.x + sf.inward.x * sf.depthM, z: sf.a.z + sf.inward.z * sf.depthM },
        ];
        const ux = (sf.b.x - sf.a.x) / (sf.lengthM || 1);
        const uz = (sf.b.z - sf.a.z) / (sf.lengthM || 1);
        const halfG = sf.grilleLengthM / 2;
        return (
          <g>
            <polygon
              points={pts(poly)}
              fill="rgba(15, 118, 110, 0.16)"
              stroke="#0f766e"
              strokeWidth={0.03}
            />
            {sf.ducted && (
              <line
                x1={sf.grilleCenter.x - ux * halfG}
                y1={sf.grilleCenter.z - uz * halfG}
                x2={sf.grilleCenter.x + ux * halfG}
                y2={sf.grilleCenter.z + uz * halfG}
                stroke="#111827"
                strokeWidth={0.08}
                strokeLinecap="butt"
              />
            )}
          </g>
        );
      })()}
      {/* Downlights */}
      {room.downlights.map((dl) => (
        <g key={dl.id}>
          <circle cx={dl.x} cy={dl.z} r={0.095} fill="#fffbeb" stroke="#d97706" strokeWidth={0.025} />
          <circle cx={dl.x} cy={dl.z} r={0.035} fill="#f59e0b" />
        </g>
      ))}
      {/* Overall span caption */}
      <text
        x={(b.minX + b.maxX) / 2}
        y={b.maxZ + 0.32}
        textAnchor="middle"
        fontSize={0.18}
        fill="#5a5248"
      >
        {fmtRoomLen(b.maxX - b.minX, units)} × {fmtRoomLen(b.maxZ - b.minZ, units)} · {fmtArea(room.areaM2, units)}
      </text>
    </svg>
  );
}

function FeatureWallSvgPreview({
  fw,
  units,
  lang,
}: {
  fw: FeatureWallGeometry;
  units: Units;
  lang: Lang;
}) {
  const padX = 0.35;
  const padY = 0.32;
  const W = fw.lenM;
  const H = fw.heightM;
  const toY = (h: number) => H - h;

  return (
    <svg
      className="cw-svg"
      viewBox={`${-padX} ${-padY} ${(W + padX * 2).toFixed(2)} ${(H + padY * 2).toFixed(2)}`}
      role="img"
      aria-label={C.elevTitle[lang]}
    >
      {/* Wall base */}
      <rect x={0} y={0} width={W} height={H} fill="#f6f3ee" stroke="#5a5248" strokeWidth={0.03} />

      {/* Accent panels */}
      {fw.panels.map((p, idx) => (
        <rect
          key={`p-${idx}`}
          x={p.s0}
          y={toY(p.y1)}
          width={p.s1 - p.s0}
          height={p.y1 - p.y0}
          fill={p.color}
          fillOpacity={p.role === "backing" ? 0.55 : 0.92}
          stroke={p.role === "stone" ? "#9b9386" : "none"}
          strokeWidth={0.015}
        />
      ))}

      {/* Vertical wood slats */}
      {fw.slats.map((sl, idx) => (
        <rect
          key={`sl-${idx}`}
          x={sl.s0}
          y={toY(sl.y1)}
          width={Math.max(0.012, sl.s1 - sl.s0)}
          height={sl.y1 - sl.y0}
          fill={fw.config.accentColor}
          stroke="#6b4b2d"
          strokeWidth={0.004}
        />
      ))}

      {/* French molding frames */}
      {fw.moldingFrames.map((f, idx) => (
        <rect
          key={`m-${idx}`}
          x={f.s0}
          y={toY(f.y1)}
          width={f.s1 - f.s0}
          height={f.y1 - f.y0}
          fill="none"
          stroke="#8b8175"
          strokeWidth={0.025}
        />
      ))}

      {/* Floating TV console */}
      {fw.floatingConsole && (
        <g>
          <rect
            x={fw.floatingConsole.s0}
            y={toY(fw.floatingConsole.elevationM + fw.floatingConsole.heightM)}
            width={fw.floatingConsole.widthM}
            height={fw.floatingConsole.heightM}
            fill={fw.floatingConsole.color}
            stroke="#2f2a25"
            strokeWidth={0.02}
            rx={0.02}
          />
          {fw.config.ledBacklight && (
            <line
              x1={fw.floatingConsole.s0 + 0.05}
              y1={toY(fw.floatingConsole.elevationM) + 0.02}
              x2={fw.floatingConsole.s1 - 0.05}
              y2={toY(fw.floatingConsole.elevationM) + 0.02}
              stroke="#f59e0b"
              strokeWidth={0.03}
            />
          )}
        </g>
      )}

      {/* Deducted door & window openings */}
      {fw.openings.map((op, idx) => (
        <g key={`op-${idx}`}>
          <rect
            x={op.s0}
            y={toY(op.top)}
            width={op.s1 - op.s0}
            height={op.top - op.bottom}
            fill={op.kind === "window" ? "#dbeafe" : "#e7e2d9"}
            stroke="#475569"
            strokeWidth={0.025}
            strokeDasharray="0.06 0.04"
          />
          <text
            x={(op.s0 + op.s1) / 2}
            y={toY((op.bottom + op.top) / 2)}
            textAnchor="middle"
            fontSize={0.13}
            fill="#334155"
          >
            {op.kind === "window" ? "WIN" : "DOOR"}
          </text>
        </g>
      ))}

      {/* Socket / switch markers */}
      {fw.socketChecks.map((sc) => (
        <circle
          key={sc.pointId}
          cx={sc.s}
          cy={toY(sc.h)}
          r={0.055}
          fill={sc.status === "conflict" ? "#dc2626" : "#16a34a"}
          stroke="#ffffff"
          strokeWidth={0.018}
        />
      ))}

      {/* Wall dimensions */}
      <text x={W / 2} y={H + 0.22} textAnchor="middle" fontSize={0.15} fill="#5a5248">
        {fmtRoomLen(W, units)} × {fmtHeightM(H, units)}
      </text>
    </svg>
  );
}

export function CeilingWallPanel({
  fp,
  design,
  lang,
  catalog,
  locked,
  focusRoomId,
  focusSubTab,
  isCeilingLookUpActive,
  onToggleCeilingLookUp,
  onSave,
  onPreview,
  onFocusRoom,
}: Props) {
  const t = (x: I18n) => x[lang];
  const units: Units = unitsOf(design);
  const defaultSlabH = design.ceilingWall?.ceilingHeightM ?? design.electric?.ceilingH ?? 2.6;

  const [subTab, setSubTab] = useState<SubTab>(() => focusSubTab ?? "ceiling");
  const [draft, setDraft] = useState<CeilingWallSettings>(() =>
    design.ceilingWall
      ? structuredClone(design.ceilingWall)
      : defaultCeilingWallSettings(fp, defaultSlabH, { placements: design.placements, cabinets: design.cabinets }),
  );
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<"saving" | "saved" | "failed" | null>(null);
  const [selectedRoomId, setSelectedRoomId] = useState<string>(() => (focusRoomId && fp.rooms.some((r) => r.id === focusRoomId) ? focusRoomId : fp.rooms[0]?.id ?? ""));
  const [selectedFwId, setSelectedFwId] = useState<string>(() => draft.featureWalls[0]?.id ?? "");

  // Stage 9: sync room & sub-tab when jumping from 3D canvas context bar
  useEffect(() => {
    if (focusRoomId && fp.rooms.some((r) => r.id === focusRoomId)) {
      setSelectedRoomId(focusRoomId);
    }
    if (focusSubTab) setSubTab(focusSubTab);
  }, [focusRoomId, focusSubTab, fp.rooms]);

  useEffect(() => {
    onPreview?.(draft);
  }, [draft, onPreview]);

  const savingSelfRef = useRef(false);
  const syncKey = JSON.stringify(design.ceilingWall ?? null) + "|" + fp.id;
  useEffect(() => {
    const next = design.ceilingWall
      ? structuredClone(design.ceilingWall)
      : defaultCeilingWallSettings(fp, design.electric?.ceilingH ?? 2.6, {
          placements: design.placements,
          cabinets: design.cabinets,
        });
    setDraft(next);
    setDirty(false);
    if (savingSelfRef.current) savingSelfRef.current = false;
    else setSaveState(null);
    if (!fp.rooms.some((r) => r.id === selectedRoomId)) setSelectedRoomId(fp.rooms[0]?.id ?? "");
    if (!next.featureWalls.some((fw) => fw.id === selectedFwId)) setSelectedFwId(next.featureWalls[0]?.id ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncKey]);

  const elecPlan = useMemo(
    () =>
      electricalPlan({
        fp,
        placements: design.placements,
        utilityPoints: design.utilityPoints,
        settings: design.electric,
        market: design.market,
        lookup: (id) => catalog.get(id),
      }),
    [fp, design.placements, design.utilityPoints, design.electric, design.market, catalog],
  );
  const plumbPlan = useMemo(
    () =>
      plumbingPlan({
        fp,
        utilityPoints: design.utilityPoints,
        settings: design.electric,
        market: design.market,
        placements: design.placements,
        lookup: (id) => catalog.get(id),
        cabinets: design.cabinets,
      }),
    [fp, design.utilityPoints, design.electric, design.market, design.placements, catalog, design.cabinets],
  );

  const plan = useMemo(
    () =>
      ceilingWallPlan({
        fp,
        settings: draft,
        market: design.market,
        ceilingH: design.electric?.ceilingH ?? 2.6,
        placements: design.placements,
        lookup: (id) => catalog.get(id),
        elecPlan,
        plumbPlan,
      }),
    [fp, draft, design.market, design.electric?.ceilingH, design.placements, catalog, elecPlan, plumbPlan],
  );

  const wIdx = useMemo(() => wallIndex(fp), [fp]);
  const roomById = useMemo(() => new Map(fp.rooms.map((r) => [r.id, r])), [fp.rooms]);
  const activeRoomId = roomById.has(selectedRoomId) ? selectedRoomId : (fp.rooms[0]?.id ?? "");
  const activeRoom = roomById.get(activeRoomId);
  const activeCeiling = plan.rooms.find((r) => r.roomId === activeRoomId);
  const activeRoomHasWindow = activeRoom ? !!windowFor(activeRoom, fp) : false;

  const activeFw = plan.featureWalls.find((f) => f.config.id === selectedFwId) ?? plan.featureWalls[0] ?? null;

  const updateDraft = (fn: (cur: CeilingWallSettings) => CeilingWallSettings) => {
    setDraft((cur) => fn(structuredClone(cur)));
    setDirty(true);
    setSaveState(null);
  };

  const patchRoomCeiling = (roomId: string, patch: Partial<RoomCeilingConfig>) => {
    const room = roomById.get(roomId);
    if (!room) return;
    updateDraft((cur) => {
      const prev = cur.rooms[roomId] ?? defaultRoomCeilingConfig(room, !!windowFor(room, fp));
      cur.rooms[roomId] = { ...prev, ...patch };
      return cur;
    });
  };

  const patchFeatureWall = (id: string, patch: Partial<FeatureWallConfig>) => {
    updateDraft((cur) => {
      cur.featureWalls = cur.featureWalls.map((fw) => (fw.id === id ? { ...fw, ...patch } : fw));
      return cur;
    });
  };

  const addFeatureWall = () => {
    const targetRoom = activeRoom ?? fp.rooms[0];
    if (!targetRoom) return;
    const newId = `fw-${Date.now().toString(36).slice(-4)}`;
    const newFw: FeatureWallConfig = {
      id: newId,
      roomId: targetRoom.id,
      wallIndex: bestFeatureWallIndex(targetRoom, fp, { placements: design.placements, cabinets: design.cabinets }),
      style: targetRoom.kind === "living" ? "floating_tv" : "wood_slats",
      slatWidthMm: 30,
      slatGapMm: 15,
      accentColor: "#b88b5a",
      secondaryColor: "#e6e1d8",
      includeFloatingConsole: targetRoom.kind === "living",
      ledBacklight: true,
    };
    updateDraft((cur) => {
      cur.featureWalls.push(newFw);
      return cur;
    });
    setSelectedFwId(newId);
  };

  const removeFeatureWall = (id: string) => {
    updateDraft((cur) => {
      cur.featureWalls = cur.featureWalls.filter((fw) => fw.id !== id);
      return cur;
    });
  };

  async function handleSave() {
    if (locked || saveState === "saving") return;
    setSaveState("saving");
    savingSelfRef.current = true;
    const ok = await onSave(draft);
    if (!ok) savingSelfRef.current = false;
    setSaveState(ok ? "saved" : "failed");
    if (ok) setDirty(false);
  }

  const moneyRange = (range: [number, number]) =>
    `${plan.bom.currency} ${range[0].toLocaleString("en")}–${range[1].toLocaleString("en")}`;

  const cwStatus: PanelStatus =
    saveState === "saving" ? "saving" : saveState === "saved" ? "saved" : saveState === "failed" ? "error" : dirty ? "unsaved" : "idle";

  return (
    <div className="cw-panel">
      {/* Top toolbar */}
      <div className="soft-card cw-toolbar">
        <PanelHeader
          title={t(C.panelTitle)}
          subtitle={t(C.panelSub)}
          status={cwStatus}
          lang={lang}
          actions={
            <button
              type="button"
              className="btn-pill primary small"
              disabled={locked || saveState === "saving"}
              onClick={() => void handleSave()}
            >
              {saveState === "saving" ? t(C.saving) : t(C.save)}
            </button>
          }
        />
        <SegmentedTabs
          value={subTab}
          onChange={setSubTab}
          ariaLabel={t(C.panelTitle)}
          items={[
            { id: "ceiling", label: t(C.tabCeiling) },
            { id: "feature", label: t(C.tabFeature) },
            { id: "bom", label: t(C.tabBom) },
          ]}
        />
        <div className="row-gap">
          <label className="cw-inline-select">
            <span className="muted tiny">{t(C.slabHeight)}</span>
            <select
              value={plan.slabHeightM.toFixed(2)}
              disabled={locked}
              onChange={(e) =>
                updateDraft((cur) => ({ ...cur, ceilingHeightM: Number(e.target.value) }))
              }
            >
              {[2.5, 2.6, 2.7, 2.8, 2.9, 3.0, 3.2, 3.4].map((h) => (
                <option key={h} value={h.toFixed(2)}>
                  {fmtHeightM(h, units)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn-pill ghost small"
            disabled={locked}
            onClick={() => {
              const auto = defaultCeilingWallSettings(fp, plan.slabHeightM, {
                placements: design.placements,
                cabinets: design.cabinets,
                acType: elecPlan.settings.acType,
                acRooms: elecPlan.settings.acRooms,
              });
              setDraft(auto);
              setDirty(true);
              setSaveState(null);
              if (auto.featureWalls[0]) setSelectedFwId(auto.featureWalls[0].id);
            }}
          >
            ✨ {t(C.autoStyle)}
          </button>
        </div>
      </div>

      {/* SUBTAB 1: CEILING BUILDER */}
      {subTab === "ceiling" && activeCeiling && activeRoom && (
        <div className="cw-body">
          <div className="cw-pills">
            {plan.rooms.map((r) => {
              const rm = roomById.get(r.roomId);
              return (
                <button
                  key={r.roomId}
                  type="button"
                  className={`scope-chip${r.roomId === activeRoomId ? " active" : ""}`}
                  onClick={() => {
                    setSelectedRoomId(r.roomId);
                    onFocusRoom?.(r.roomId);
                  }}
                >
                  <i
                    className={`dot ${r.clearHeight.status === "ok" ? "ok" : r.clearHeight.status === "warn" ? "warn" : "risk"}`}
                    aria-hidden="true"
                  />{" "}
                  {rm?.name[lang] ?? r.roomId} · {t(CEILING_STYLE_LABEL[r.config.style])}
                </button>
              );
            })}
          </div>

          <div className="cw-grid">
            {/* Left: SVG reflected ceiling plan & clear-height badge */}
            <div className="soft-card cw-preview">
              <div className="cw-preview-head">
                <b className="serif">{t(C.rcpTitle)} · {activeRoom.name[lang]}</b>
                <span
                  className={`chip ${
                    activeCeiling.clearHeight.status === "ok"
                      ? "ok"
                      : activeCeiling.clearHeight.status === "warn"
                      ? "warn"
                      : "risk"
                  }`}
                >
                  {t(C.remainingClear)}: {fmtHeightM(activeCeiling.clearHeight.minClearHeightM, units)} ·{" "}
                  {activeCeiling.clearHeight.status === "ok"
                    ? t(C.clearOk)
                    : activeCeiling.clearHeight.status === "warn"
                    ? t(C.clearWarn)
                    : t(C.clearRisk)}
                </span>
              </div>
              <CeilingSvgPreview room={activeCeiling} units={units} lang={lang} />
              <div className="cw-legend tiny muted">
                <span><i style={{ background: "#b67c32" }} />{t(C.legendCove)} ({activeCeiling.covePerimeterM} m)</span>
                <span><i style={{ background: "#4a6b7c" }} />{t(C.legendCurtain)} ({activeCeiling.curtainBox?.lengthM ?? 0} m)</span>
                <span><i style={{ background: "#8a5f2c" }} />{t(C.legendDownlight)} ({activeCeiling.downlights.length})</span>
                {activeCeiling.acSoffit && (
                  <span><i style={{ background: "#0f766e" }} />{t(C.legendAcSoffit)} ({fmtMm(activeCeiling.acSoffit.dropMm, units)})</span>
                )}
              </div>
              {activeCeiling.clearHeight.warning && (
                <div className={`cw-alert ${activeCeiling.clearHeight.status}`}>
                  ⚠ {t(activeCeiling.clearHeight.warning)}
                </div>
              )}
              {(() => {
                const roomClashes = plan.mepClashes.filter((c) => c.roomId === activeCeiling.roomId);
                if (!roomClashes.length) return null;
                return (
                  <div className="cw-alert warn" style={{ marginTop: 8 }}>
                    <div className="row-between" style={{ gap: 8, marginBottom: 4 }}>
                      <b>⚠ {t(C.mepClashTitle)} ({roomClashes.length})</b>
                      {!locked && (
                        <button
                          type="button"
                          className="btn-pill ghost small"
                          onClick={() => {
                            const maxSoffit = Math.max(
                              activeCeiling.config.acSoffitMm,
                              ...roomClashes
                                .filter((c) => c.kind === "ducted_ac" || c.kind === "refrigerant")
                                .map((c) => c.requiredDropMm),
                            );
                            const maxDrop = Math.max(
                              activeCeiling.config.dropMm,
                              ...roomClashes
                                .filter((c) => c.kind !== "ducted_ac" && c.kind !== "refrigerant")
                                .map((c) => c.requiredDropMm),
                            );
                            patchRoomCeiling(activeRoom.id, {
                              acSoffitMm: maxSoffit,
                              dropMm: maxDrop,
                            });
                          }}
                        >
                          {t(C.mepClashApply)}
                        </button>
                      )}
                    </div>
                    {roomClashes.map((c) => (
                      <div key={c.id} className="small" style={{ marginTop: 4 }}>
                        <div>{t(c.message)}</div>
                        <div className="muted tiny">{t(c.suggestion)}</div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            {/* Right: C-end ceiling controls */}
            <div className="soft-card cw-controls">
              <CeilingStyleGallery
                activeStyle={activeCeiling.config.style}
                activeRoomId={activeRoom.id}
                activeRoomName={activeRoom.name[lang]}
                currentDropMm={activeCeiling.config.dropMm}
                coveLed={activeCeiling.config.coveLed}
                moistureResistant={activeCeiling.config.moistureResistant}
                units={units}
                lang={lang}
                locked={locked}
                isCeilingLookUpActive={isCeilingLookUpActive}
                onToggleCeilingLookUp={onToggleCeilingLookUp}
                onSelectStyle={(st: CeilingStyle) => {
                  const nextDrop =
                    st === "flat"
                      ? activeCeiling.config.moistureResistant
                        ? 120
                        : 0
                      : st === "double_eyelid"
                      ? 180
                      : st === "cove"
                      ? 200
                      : 220;
                  patchRoomCeiling(activeRoom.id, {
                    style: st,
                    dropMm: nextDrop,
                    coveLed: st === "cove" || st === "suspended" || (st === "double_eyelid" && activeCeiling.config.coveLed),
                  });
                }}
              />

              <div className="cw-form-grid">
                <label className="field">
                  <span>{t(C.dropDepth)}: <b>{fmtMm(activeCeiling.config.dropMm, units)}</b></span>
                  <input
                    type="range"
                    min={0}
                    max={400}
                    step={10}
                    disabled={locked}
                    value={activeCeiling.config.dropMm}
                    onChange={(e) => patchRoomCeiling(activeRoom.id, { dropMm: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <span>{t(C.acSoffit)}: <b>{fmtMm(activeCeiling.config.acSoffitMm, units)}</b></span>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={20}
                    disabled={locked}
                    value={activeCeiling.config.acSoffitMm}
                    onChange={(e) => patchRoomCeiling(activeRoom.id, { acSoffitMm: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <span>{t(C.curtainBox)}</span>
                  <select
                    disabled={locked || !activeRoomHasWindow}
                    value={activeRoomHasWindow ? activeCeiling.config.curtainBox : "none"}
                    onChange={(e) =>
                      patchRoomCeiling(activeRoom.id, { curtainBox: e.target.value as CurtainBoxMode })
                    }
                  >
                    {CURTAIN_BOX_MODES.map((m) => (
                      <option key={m} value={m}>{t(CURTAIN_BOX_LABEL[m])}</option>
                    ))}
                  </select>
                  {!activeRoomHasWindow && <small className="muted tiny">{t(C.noWindowHint)}</small>}
                </label>

                <label className="field">
                  <span>{t(C.downlights)}: <b>{activeCeiling.config.downlightCount}</b></span>
                  <input
                    type="range"
                    min={0}
                    max={16}
                    step={1}
                    disabled={locked}
                    value={activeCeiling.config.downlightCount}
                    onChange={(e) => patchRoomCeiling(activeRoom.id, { downlightCount: Number(e.target.value) })}
                  />
                </label>
              </div>

              <div className="cw-toggles">
                <label className="cw-check">
                  <input
                    type="checkbox"
                    disabled={locked || activeCeiling.config.style === "flat"}
                    checked={activeCeiling.config.coveLed && activeCeiling.config.style !== "flat"}
                    onChange={(e) => patchRoomCeiling(activeRoom.id, { coveLed: e.target.checked })}
                  />
                  <span>{t(C.coveLed)}</span>
                </label>
                <label className="cw-check">
                  <input
                    type="checkbox"
                    disabled={locked}
                    checked={!!activeCeiling.config.moistureResistant}
                    onChange={(e) => patchRoomCeiling(activeRoom.id, { moistureResistant: e.target.checked })}
                  />
                  <span>{t(C.moistureBoard)}</span>
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: FEATURE WALLS */}
      {subTab === "feature" && (
        <div className="cw-body">
          <div className="cw-pills">
            {plan.featureWalls.map((fw) => {
              const rm = roomById.get(fw.roomId);
              return (
                <button
                  key={fw.config.id}
                  type="button"
                  className={`scope-chip${activeFw?.config.id === fw.config.id ? " active" : ""}`}
                  onClick={() => setSelectedFwId(fw.config.id)}
                >
                  {rm?.name[lang] ?? fw.roomId} · W{fw.wallIndex + 1} · {t(FEATURE_WALL_STYLE_LABEL[fw.config.style])}
                </button>
              );
            })}
            <button type="button" className="btn-pill ghost small" disabled={locked} onClick={addFeatureWall}>
              {t(C.addFeatureWall)}
            </button>
          </div>

          {!activeFw ? (
            <div className="soft-card">
              <p className="muted small">{t(C.noFeatureWalls)}</p>
              <button type="button" className="btn-pill primary small" disabled={locked} onClick={addFeatureWall}>
                {t(C.addFeatureWall)}
              </button>
            </div>
          ) : (
            <div className="cw-grid">
              {/* Left: SVG elevation preview + socket clearance */}
              <div className="soft-card cw-preview">
                <div className="row-between">
                  <b>{t(C.elevTitle)} · {roomById.get(activeFw.roomId)?.name[lang]}</b>
                  <span className="muted tiny">
                    {t(C.openingsDeducted)}: {fmtArea(activeFw.openingAreaM2, units)}
                  </span>
                </div>
                <FeatureWallSvgPreview fw={activeFw} units={units} lang={lang} />
                <div className="cw-metrics tiny">
                  <span><b>{t(C.slatsQty)}:</b> {activeFw.slatCount} ({activeFw.slatLinearM} m)</span>
                  <span><b>{t(C.panelArea)}:</b> {fmtArea(activeFw.accentPanelAreaM2, units)}</span>
                  <span><b>{t(C.moldingLen)}:</b> {activeFw.moldingLinearM} m</span>
                </div>
                <div className="cw-sockets">
                  <div className="tiny muted"><b>{t(C.socketCheck)}</b></div>
                  {activeFw.socketChecks.length === 0 ? (
                    <div className="tiny muted">{t(C.noSockets)}</div>
                  ) : (
                    <ul>
                      {activeFw.socketChecks.map((sc) => (
                        <li key={sc.pointId} className={sc.status === "conflict" ? "cw-conflict" : "muted"}>
                          {sc.status === "conflict" ? "⚠ " : "✓ "}
                          {t(sc.message)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Right: Feature wall configurator */}
              <div className="soft-card cw-controls">
                <div className="row-between">
                  <span className="cw-section-label">{t(C.featureStyle)}</span>
                  <button
                    type="button"
                    className="link-btn"
                    disabled={locked}
                    onClick={() => removeFeatureWall(activeFw.config.id)}
                  >
                    {t(C.removeFeatureWall)}
                  </button>
                </div>

                <div className="cw-form-grid">
                  <label className="field">
                    <span>{t(C.roomLabel)}</span>
                    <select
                      disabled={locked}
                      value={activeFw.roomId}
                      onChange={(e) => {
                        const nextRoom = roomById.get(e.target.value);
                        if (!nextRoom) return;
                        patchFeatureWall(activeFw.config.id, {
                          roomId: nextRoom.id,
                          wallIndex: bestFeatureWallIndex(nextRoom, fp),
                        });
                      }}
                    >
                      {fp.rooms.map((r) => (
                        <option key={r.id} value={r.id}>{r.name[lang]}</option>
                      ))}
                    </select>
                  </label>

                  <label className="field">
                    <span>{t(C.wallFace)}</span>
                    <select
                      disabled={locked}
                      value={activeFw.wallIndex}
                      onChange={(e) => patchFeatureWall(activeFw.config.id, { wallIndex: Number(e.target.value) })}
                    >
                      {(wIdx.byRoom.get(activeFw.roomId) ?? []).map((w) => (
                        <option key={w.index} value={w.index}>
                          Wall #{w.index + 1} ({fmtRoomLen(w.len, units)})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="cw-style-grid">
                  {FEATURE_WALL_STYLES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={locked}
                      className={`cw-style-card${activeFw.config.style === st ? " active" : ""}`}
                      onClick={() =>
                        patchFeatureWall(activeFw.config.id, {
                          style: st as FeatureWallStyle,
                          includeFloatingConsole: st === "floating_tv" ? true : activeFw.config.includeFloatingConsole,
                        })
                      }
                    >
                      <b>{t(FEATURE_WALL_STYLE_LABEL[st])}</b>
                      <small className="muted">{t(FEATURE_WALL_BLURB[st])}</small>
                    </button>
                  ))}
                </div>

                {activeFw.config.style !== "french_molding" && (
                  <div className="cw-form-grid">
                    <label className="field">
                      <span>{t(C.slatWidth)}: <b>{fmtMm(activeFw.config.slatWidthMm, units)}</b></span>
                      <input
                        type="range"
                        min={20}
                        max={60}
                        step={5}
                        disabled={locked}
                        value={activeFw.config.slatWidthMm}
                        onChange={(e) => patchFeatureWall(activeFw.config.id, { slatWidthMm: Number(e.target.value) })}
                      />
                    </label>
                    <label className="field">
                      <span>{t(C.slatGap)}: <b>{fmtMm(activeFw.config.slatGapMm, units)}</b></span>
                      <input
                        type="range"
                        min={10}
                        max={40}
                        step={5}
                        disabled={locked}
                        value={activeFw.config.slatGapMm}
                        onChange={(e) => patchFeatureWall(activeFw.config.id, { slatGapMm: Number(e.target.value) })}
                      />
                    </label>
                  </div>
                )}

                <div>
                  <div className="tiny muted">{t(C.accentColor)}</div>
                  <div className="cw-swatches">
                    {FEATURE_WALL_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        disabled={locked}
                        className={`cw-swatch${activeFw.config.accentColor === sw.hex ? " active" : ""}`}
                        style={{ background: sw.hex }}
                        title={t(sw.label)}
                        aria-label={t(sw.label)}
                        onClick={() => patchFeatureWall(activeFw.config.id, { accentColor: sw.hex })}
                      />
                    ))}
                  </div>
                </div>

                <div className="cw-toggles">
                  <label className="cw-check">
                    <input
                      type="checkbox"
                      disabled={locked}
                      checked={activeFw.config.includeFloatingConsole}
                      onChange={(e) =>
                        patchFeatureWall(activeFw.config.id, { includeFloatingConsole: e.target.checked })
                      }
                    />
                    <span>{t(C.floatingConsole)}</span>
                  </label>
                  <label className="cw-check">
                    <input
                      type="checkbox"
                      disabled={locked}
                      checked={!!activeFw.config.ledBacklight}
                      onChange={(e) => patchFeatureWall(activeFw.config.id, { ledBacklight: e.target.checked })}
                    />
                    <span>{t(C.ledBacklight)}</span>
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: CARPENTRY BOM */}
      {subTab === "bom" && (
        <div className="cw-body">
          <div className="cw-kpi-grid">
            <div className="soft-card cw-kpi">
              <small className="muted">{t(C.kpiGypsum)}</small>
              <b>{plan.bom.gypsumBoards} · {plan.bom.lightSteelKeelM} m</b>
              <span className="tiny muted">{fmtArea(plan.bom.gypsumAreaM2, units)}</span>
            </div>
            <div className="soft-card cw-kpi">
              <small className="muted">{t(C.kpiLighting)}</small>
              <b>{plan.bom.ledStripM} m · {plan.bom.ledDrivers} · {plan.bom.downlightCount}</b>
              <span className="tiny muted">{t(C.curtainBox)}: {plan.bom.curtainBoxM} m</span>
            </div>
            <div className="soft-card cw-kpi">
              <small className="muted">{t(C.kpiFeature)}</small>
              <b>{plan.bom.woodSlatCount} · {fmtArea(plan.bom.accentPanelAreaM2, units)} · {plan.bom.moldingLinearM} m</b>
              <span className="tiny muted">{plan.featureWalls.length} wall(s)</span>
            </div>
            <div className="soft-card cw-kpi cw-kpi-accent">
              <small className="muted">{t(C.kpiCost)}</small>
              <b>{moneyRange(plan.bom.totalLocalRange)}</b>
              <span className="tiny muted">{plan.bom.market} · {plan.bom.currency}</span>
            </div>
          </div>

          <div className="soft-card">
            <table className="cab-table">
              <thead>
                <tr>
                  <th>{t(C.colItem)}</th>
                  <th className="num">{t(C.colQty)}</th>
                  <th className="num">{t(C.colRange)}</th>
                </tr>
              </thead>
              <tbody>
                {plan.bom.lines.map((line) => (
                  <tr key={line.key}>
                    <td>{t(line.label)}</td>
                    <td className="num">{line.qty} {t(line.unit)}</td>
                    <td className="num">{moneyRange([line.localLow, line.localHigh])}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <details className="tiling-explain" open>
              <summary>{t(C.howCalc)}</summary>
              <ul className="cw-explain-list">
                {plan.bom.explain.map((ex, idx) => (
                  <li key={idx} className="small muted">{t(ex)}</li>
                ))}
              </ul>
            </details>
          </div>
        </div>
      )}
    </div>
  );
}

export default CeilingWallPanel;
