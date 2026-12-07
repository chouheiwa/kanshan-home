"use client";

// Stage 11: Interactive Wall Demolition/Reconstruction (Red/Blue + Load-Bearing Safety Lock),
// Structural Elements (Columns/Flues/Pipe Shafts/Arches/Niches), Floor Borders (波打线/拼花/过渡),
// Recessed Magnetic-Track Lighting (无主灯磁吸轨道 + 弧形边吊), and Live Demolition/Masonry BOM Panel.
import { useEffect, useMemo, useRef, useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import { roomInterior } from "@/lib/home/geometry";
import { STRUCTURAL_LEGEND_COPY } from "@/lib/home/structuralGuard";
import { extractEditableWalls, type EditableWall } from "@/lib/home/wallEdit";
import {
  buildRenovationBom,
  emptyRenovationSettings,
  FLOOR_BORDER_STYLE_LABEL,
  FLOOR_BORDER_STYLES,
  STRUCTURAL_ELEMENT_KINDS,
  STRUCTURAL_KIND_LABEL,
  suggestStructuralForFloorplan,
  WALL_EDIT_KIND_LABEL,
  WALL_EDIT_KINDS,
  WALL_MATERIAL_LABEL,
  WALL_MATERIALS,
  wallLengthM,
  type FloorBorderSpec,
  type FloorBorderStyle,
  type MagneticTrackSpec,
  type RenovationSettings,
  type StructuralElement,
  type StructuralElementKind,
  type WallEditKind,
  type WallMaterial,
  type WallModification,
} from "@/lib/home/renovation";
import type { Design, Floorplan, Lang, Pt, Units } from "@/lib/home/types";
import { fmtArea, fmtLen, fmtRoomLen, unitsOf } from "@/lib/home/units";
import { CollapsibleAdvanced, MetricStrip, PanelHeader, SegmentedTabs, type PanelStatus } from "./PanelPrimitives";
import { money } from "./ui";

const R = {
  title: tr("Demolition & Architectural Modeling", "拆改与非标造型", "拆改與非標造型", "解体・造作モデリング"),
  sub: tr(
    "Red/Blue wall demolition & reconstruction with load-bearing lock, structural arches/niches, floor borders & magnetic tracks.",
    "红蓝拆砌墙（带承重墙安全锁）、结构柱/烟道/拱门/壁龛、地面波打线与无主灯磁吸轨道及实时工程量清单。",
    "紅藍拆砌牆（帶承重牆安全鎖）、結構柱/煙道/拱門/壁龕、地面波打線與無主燈磁吸軌道及即時工程量清單。",
    "赤/青の解体・新設壁（耐力壁安全ロック付）、柱・煙道・アーチ・ニッチ、床ボーダーとマグネットトラックを一括設計。",
  ),
  save: tr("Save renovation", "保存拆改方案", "儲存拆改方案", "改修プランを保存"),
  saving: tr("Saving…", "保存中…", "儲存緊…", "保存中…"),
  tabWalls: tr("Walls", "拆砌", "拆砌", "解体"),
  tabStruct: tr("Struct", "结构", "結構", "造作"),
  tabDecor: tr("Track", "波打灯", "波打燈", "照明"),
  tabBom: tr("BOM", "清单", "清單", "積算"),
  addDemolish: tr("+ Demolish Wall (Red)", "+ 添加拆除墙（红）", "+ 新增拆除牆（紅）", "+ 解体壁を追加（赤）"),
  addNewWall: tr("+ Build New Wall (Blue)", "+ 添加新建墙（蓝）", "+ 新增新建牆（藍）", "+ 新設壁を追加（青）"),
  autoStruct: tr("Auto-fill typical structure", "一键补齐常见烟道/壁龛/拱门", "一鍵補齊常見煙道/壁龕/拱門", "標準ダクト・ニッチを自動配置"),
  addStruct: tr("+ Add element", "+ 添加结构造型", "+ 新增結構造型", "+ 造作を追加"),
  addBorder: tr("+ Add floor border", "+ 添加地面波打线", "+ 新增地面波打線", "+ 床ボーダーを追加"),
  addTrack: tr("+ Add magnetic track", "+ 添加磁吸轨道", "+ 新增磁吸軌道", "+ マグネットレールを追加"),
  loadBearing: tr("Load-bearing wall (Safety Lock)", "承重墙（安全锁）", "承重牆（安全鎖）", "耐力壁（安全ロック）"),
  safetyLockBanner: tr("Load-Bearing Safety Lock Active", "承重墙安全锁已触发拦截", "承重牆安全鎖已觸發攔截", "耐力壁安全ロックが作動中"),
  wallKind: tr("Action", "拆改类型", "拆改類型", "区分"),
  wallMat: tr("Material", "墙体材质", "牆體材質", "壁材"),
  wallThick: tr("Thickness", "墙厚", "牆厚", "壁厚"),
  wallLen: tr("Length", "长度", "長度", "長さ"),
  wallHeight: tr("Height", "高度", "高度", "高さ"),
  room: tr("Room", "所属房间", "所屬房間", "部屋"),
  width: tr("Width", "宽度", "闊度", "幅"),
  depth: tr("Depth", "进深", "進深", "奥行"),
  height: tr("Height", "高度", "高度", "高さ"),
  archRadius: tr("Arch radius", "起拱半径", "起拱半徑", "アーチ半径"),
  archSpring: tr("Spring height", "起拱高度", "起拱高度", "起拱高さ"),
  shelves: tr("Shelves", "隔板层数", "隔板層數", "棚段数"),
  ledBacklight: tr("Warm LED backlight", "内嵌防潮灯带", "內嵌防潮燈帶", "間接LED照明"),
  soundproofWrap: tr("Acoustic soundproof wrap", "阻尼隔音棉包管", "阻尼隔音棉包管", "防音シート巻き"),
  borderStyle: tr("Border style", "拼接样式", "拼接樣式", "スタイル"),
  borderWidth: tr("Strip width", "边宽", "邊闊", "幅"),
  borderColor: tr("Colour", "主色", "主色", "カラー"),
  fixtures: tr("LED modules", "磁吸灯具数", "磁吸燈具數", "灯具数"),
  flushMount: tr("Pre-embedded trimless", "预埋无边框轨道", "預埋無邊框軌道", "埋込フレームレス"),
  curvedSoffit: tr("Curved soffit ceiling", "配弧形边吊造型", "配弧形邊吊造型", "アール下がり天井"),
  remove: tr("Delete", "删除", "刪除", "削除"),
  legendDemo: tr("Demolish (Red)", "拆除（红）", "拆除（紅）", "解体（赤）"),
  legendNew: tr("Build New (Blue)", "新建（蓝）", "新建（藍）", "新設（青）"),
  legendLocked: tr("Load-Bearing Lock", "承重拦截", "承重攔截", "耐力壁ロック"),
  legendStruct: tr("Structure / Track", "结构 / 轨道", "結構 / 軌道", "構造・レール"),
  kpiDemoArea: tr("Demolish Area", "拆墙面积", "拆牆面積", "解体面積"),
  kpiRubble: tr("Rubble & Haulage", "建渣与清运", "建渣與清運", "廃材・搬出"),
  kpiNewWall: tr("New Partition", "新建墙体", "新建牆體", "新設壁面積"),
  kpiPlaster: tr("Plastering", "抹灰挂网", "批盪掛網", "左官・下地"),
  kpiTrack: tr("Magnetic Track", "磁吸轨道", "磁吸軌道", "マグネットレール"),
  kpiTotal: tr("Est. Cost Range", "市场参考区间", "市場參考區間", "施工目安レンジ"),
  bagsUnit: tr("bags", "袋", "袋", "袋"),
  tripsUnit: tr("trips", "车", "車", "台"),
  emptyWalls: tr("No wall changes yet. Add a red demolished wall or blue new partition above.", "暂无拆砌墙记录，点击上方按钮添加红线拆墙或蓝线新建隔墙。", "暫無拆砌牆記錄，點擊上方按鈕新增紅線拆牆或藍線新建隔牆。", "解体・新設壁はまだありません。上のボタンから追加してください。"),
  emptyStruct: tr("No structural elements yet. Add columns, flues, arches, or wall niches above.", "暂无结构柱、烟道、拱门或壁龛，可点击上方按钮快速添加。", "暫無結構柱、煙道、拱門或壁龕，可點擊上方按鈕快速新增。", "柱・煙道・アーチ・ニッチはまだありません。"),
  emptyDecor: tr("No floor borders or magnetic tracks configured yet.", "暂无波打线或磁吸轨道配置，点击上方按钮添加。", "暫無波打線或磁吸軌道配置，點擊上方按鈕新增。", "床ボーダーやマグネットレールはまだありません。"),
  explainTitle: tr("Detailed takeoff & construction notes", "详细工程算量与工艺交底", "詳細工程算量與工藝交底", "詳細積算・施工メモ"),
  blockedBadge: tr("BLOCKED", "已拦截", "已攔截", "ブロック"),
  sharedWallsTitle: tr(
    "Interior Shared Walls (Real 2D/3D Demolition)",
    "户内共享隔墙 · 承重识别与真打通",
    "戶內共享隔牆 · 承重識別與真打通",
    "室内間仕切り壁・耐力判定と撤去統合",
  ),
  demolishMergeBtn: tr("Demolish & Merge", "真打通合并空间", "真打通合併空間", "壁を撤去して空間統合"),
  lockedBtn: tr("Locked · No Demolition", "严禁拆改（查看法规）", "嚴禁拆改（查看法規）", "解体厳禁（法令確認）"),
  partitionTag: tr("Hollow · Removable", "空心非承重 · 可打通", "空心非承重 · 可打通", "非耐力・撤去可"),
  bearingTag: tr("Solid · Load-Bearing", "实心承重墙 · 不可拆", "實心承重牆 · 不可拆", "耐力壁・解体不可"),
  shelterTag: tr("HDB Shelter · Protected", "防空壕 · 严禁拆改", "防空壕 · 嚴禁拆改", "シェルター・加工厳禁"),
  counterweightTag: tr("Counterweight · Protected", "阳台配重墙 · 不可拆", "露台配重牆 · 不可拆", "配重壁・解体不可"),
};

const BORDER_SWATCHES = ["#1E293B", "#334155", "#78716C", "#92400E", "#1F2937", "#B45309"];

type SubTab = "walls" | "structure" | "decor" | "bom";

type Props = {
  fp: Floorplan;
  design: Design;
  lang: Lang;
  locked: boolean;
  onSave: (renovation: RenovationSettings) => Promise<boolean>;
  onPreview?: (renovation: RenovationSettings) => void;
  onOpenWallEditor?: () => void;
  onDemolishPartitionWall?: (wall: EditableWall) => Promise<boolean> | boolean;
};

/** Interactive 2D Red/Blue Demolition, Reconstruction, Structural & Track Plan SVG (Sales-Office Solid vs Hollow Wall Standard). */
function RenovationPlanSvg({
  fp,
  settings,
  lang,
  units,
  editableWalls,
}: {
  fp: Floorplan;
  settings: RenovationSettings;
  lang: Lang;
  units: Units;
  editableWalls: EditableWall[];
}) {
  const pad = 0.85;
  const minX = fp.bounds.minX - pad;
  const minZ = fp.bounds.minZ - pad;
  const vbW = Math.max(4, fp.bounds.maxX - fp.bounds.minX + pad * 2);
  const vbH = Math.max(4, fp.bounds.maxZ - fp.bounds.minZ + pad * 2);

  return (
    <svg
      className="reno-plan-svg"
      viewBox={`${minX} ${minZ} ${vbW} ${vbH}`}
      role="img"
      aria-label={R.title[lang]}
    >
      {/* Room base polygons */}
      {fp.rooms.map((room) => {
        const pts = room.polygon.map((p) => `${p.x},${p.z}`).join(" ");
        const c = roomInterior(room.polygon);
        return (
          <g key={room.id}>
            <polygon
              points={pts}
              fill="#F8FAFC"
              stroke="none"
            />
            <text
              x={c.x}
              y={c.z}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={0.28}
              fill="#64748B"
            >
              {room.name[lang]}
            </text>
          </g>
        );
      })}

      {/* Sales-Office Architectural Base Walls: Solid Charcoal (#0F172A) = Load-Bearing, Hollow White Double-Line = Partition */}
      {editableWalls.map((w) => {
        const isSpecial = w.structuralKind === "shelter" || w.structuralKind === "counterweight";
        return (
          <g key={`base-${w.id}`}>
            {w.isLoadBearing ? (
              <>
                {isSpecial && (
                  <line
                    x1={w.a.x}
                    y1={w.a.z}
                    x2={w.b.x}
                    y2={w.b.z}
                    stroke="#DC2626"
                    strokeWidth={0.22}
                    strokeLinecap="square"
                  />
                )}
                <line
                  x1={w.a.x}
                  y1={w.a.z}
                  x2={w.b.x}
                  y2={w.b.z}
                  stroke="#0F172A"
                  strokeWidth={0.18}
                  strokeLinecap="square"
                />
              </>
            ) : (
              <>
                <line
                  x1={w.a.x}
                  y1={w.a.z}
                  x2={w.b.x}
                  y2={w.b.z}
                  stroke="#334155"
                  strokeWidth={0.13}
                  strokeLinecap="butt"
                />
                <line
                  x1={w.a.x}
                  y1={w.a.z}
                  x2={w.b.x}
                  y2={w.b.z}
                  stroke="#FFFFFF"
                  strokeWidth={0.07}
                  strokeLinecap="butt"
                />
              </>
            )}
          </g>
        );
      })}

      {/* Floor Borders (inset dashed/solid room loops) */}
      {settings.floorBorders.map((b) => {
        const room = fp.rooms.find((r) => r.id === b.roomId);
        if (!room) return null;
        const c = roomInterior(room.polygon);
        const inset = Math.max(0.15, (b.insetMm ?? 300) / 1000);
        const pts = room.polygon
          .map((p) => {
            const dx = c.x - p.x;
            const dz = c.z - p.z;
            const d = Math.hypot(dx, dz) || 1;
            const step = Math.min(inset, d * 0.35);
            return `${(p.x + (dx / d) * step).toFixed(2)},${(p.z + (dz / d) * step).toFixed(2)}`;
          })
          .join(" ");
        return (
          <polygon
            key={b.id}
            points={pts}
            fill="none"
            stroke={b.color}
            strokeWidth={b.style === "double_border" ? 0.1 : 0.06}
            strokeDasharray={b.style === "hex_wood_transition" ? "0.14 0.08" : undefined}
            opacity={0.78}
          />
        );
      })}

      {/* Ceiling Magnetic Tracks */}
      {settings.magneticTracks.map((t) => {
        if (t.path.length < 2) return null;
        const pts = t.path.map((p) => `${p.x},${p.z}`).join(" ");
        return (
          <g key={t.id}>
            <polyline
              points={pts}
              fill="none"
              stroke="#0F172A"
              strokeWidth={0.08}
              strokeDasharray={t.flushMount ? undefined : "0.15 0.06"}
            />
            {t.path.map((p, pi) => (
              <circle key={pi} cx={p.x} cy={p.z} r={0.08} fill="#F59E0B" />
            ))}
          </g>
        );
      })}

      {/* Structural Elements */}
      {settings.structural.map((el) => {
        const w = Math.max(0.24, el.widthMm / 1000);
        const d = Math.max(0.2, el.depthMm / 1000);
        const fill =
          el.kind === "arch_doorway"
            ? "#DBEAFE"
            : el.kind === "wall_niche"
              ? "#FEF3C7"
              : "#E2E8F0";
        const stroke =
          el.kind === "arch_doorway"
            ? "#2563EB"
            : el.kind === "wall_niche"
              ? "#D97706"
              : "#475569";
        return (
          <g key={el.id} transform={`translate(${el.x}, ${el.z}) rotate(${el.rotDeg ?? 0})`}>
            <rect
              x={-w / 2}
              y={-d / 2}
              width={w}
              height={d}
              fill={fill}
              stroke={stroke}
              strokeWidth={0.06}
              rx={el.kind === "arch_doorway" ? 0.08 : 0.02}
            />
            <text
              x={0}
              y={d / 2 + 0.24}
              textAnchor="middle"
              fontSize={0.22}
              fontWeight={600}
              fill={stroke}
            >
              {el.kind === "arch_doorway" ? "ARCH" : el.kind === "wall_niche" ? "NICHE" : el.kind.toUpperCase()}
            </text>
          </g>
        );
      })}

      {/* Red Demolish / Blue New Walls */}
      {settings.walls.map((w) => {
        const isDemo = w.kind === "demolish";
        const stroke = isDemo ? (w.isLoadBearing ? "#B91C1C" : "#EF4444") : "#2563EB";
        const mx = (w.p1.x + w.p2.x) / 2;
        const mz = (w.p1.z + w.p2.z) / 2;
        const len = wallLengthM(w);
        return (
          <g key={w.id}>
            <line
              x1={w.p1.x}
              y1={w.p1.z}
              x2={w.p2.x}
              y2={w.p2.z}
              stroke={stroke}
              strokeWidth={Math.max(0.14, w.thicknessMm / 1000)}
              strokeDasharray={isDemo ? "0.22 0.12" : undefined}
              strokeLinecap="round"
            />
            <text
              x={mx}
              y={mz - 0.18}
              textAnchor="middle"
              fontSize={0.22}
              fontWeight={700}
              fill={stroke}
            >
              {isDemo && w.isLoadBearing ? "🔒 " : ""}
              {fmtRoomLen(len, units)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Pick an interior shared wall segment between two rooms as a realistic default wall edit. */
function defaultWallSegment(fp: Floorplan, index: number): { p1: Pt; p2: Pt; roomId?: string } {
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen") ?? fp.rooms[1] ?? living;
  if (living && kitchen && living.id !== kitchen.id) {
    const cL = roomInterior(living.polygon);
    const cK = roomInterior(kitchen.polygon);
    const mx = +((cL.x + cK.x) / 2).toFixed(2);
    const mz = +((cL.z + cK.z) / 2).toFixed(2);
    const offset = (index % 3) * 0.45;
    return {
      p1: { x: +(mx - 1.0).toFixed(2), z: +(mz + offset).toFixed(2) },
      p2: { x: +(mx + 1.0).toFixed(2), z: +(mz + offset).toFixed(2) },
      roomId: living.id,
    };
  }
  const c = living ? roomInterior(living.polygon) : { x: 0, z: 0 };
  const dy = (index % 4) * 0.5;
  return {
    p1: { x: +(c.x - 1.1).toFixed(2), z: +(c.z + dy).toFixed(2) },
    p2: { x: +(c.x + 1.1).toFixed(2), z: +(c.z + dy).toFixed(2) },
    roomId: living?.id,
  };
}

export function RenovationPanel({ fp, design, lang, locked, onSave, onPreview, onOpenWallEditor, onDemolishPartitionWall }: Props) {
  const units = unitsOf(design);
  const initialSettings = useMemo<RenovationSettings>(
    () => (design.renovation ? structuredClone(design.renovation) : emptyRenovationSettings()),
    [design.renovation],
  );

  const [draft, setDraft] = useState<RenovationSettings>(initialSettings);
  const [subTab, setSubTab] = useState<SubTab>("walls");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [structuralBlockMsg, setStructuralBlockMsg] = useState<string | null>(null);
  const [demolishingWallId, setDemolishingWallId] = useState<string | null>(null);

  useEffect(() => {
    onPreview?.(draft);
  }, [draft, onPreview]);

  const savingSelfRef = useRef(false);
  const savedKey = JSON.stringify(design.renovation ?? null);
  useEffect(() => {
    setDraft(design.renovation ? structuredClone(design.renovation) : emptyRenovationSettings());
    if (savingSelfRef.current) {
      savingSelfRef.current = false;
    } else {
      setSaveState("idle");
    }
  }, [design.id, design.floorplanRevision, savedKey]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(initialSettings), [draft, initialSettings]);
  const shelterRoomId = design.electric?.shelterRoomId;
  const editableWalls = useMemo(
    () => extractEditableWalls(fp, { shelterRoomId, market: design.market }),
    [fp, shelterRoomId, design.market],
  );
  const interiorSharedWalls = useMemo(
    () => editableWalls.filter((w) => w.roomIds.length === 2),
    [editableWalls],
  );
  const bom = useMemo(
    () => buildRenovationBom(draft, fp, design.market, shelterRoomId),
    [draft, fp, design.market, shelterRoomId],
  );
  const ceilingH = design.electric?.ceilingH ?? 2.6;

  const handleRealDemolishWall = async (wall: EditableWall) => {
    if (wall.isLoadBearing) {
      setStructuralBlockMsg(
        wall.legalWarning?.[lang] ?? wall.loadBearingReason?.[lang] ?? R.safetyLockBanner[lang],
      );
      return;
    }
    setStructuralBlockMsg(null);
    if (!onDemolishPartitionWall) return;
    setDemolishingWallId(wall.id);
    try {
      await onDemolishPartitionWall(wall);
    } finally {
      setDemolishingWallId(null);
    }
  };

  const updateDraft = (updater: (prev: RenovationSettings) => RenovationSettings) => {
    setDraft((prev) => updater(prev));
    setSaveState("idle");
  };

  // Wall actions
  const addWall = (kind: WallEditKind) => {
    const seg = defaultWallSegment(fp, draft.walls.length);
    const id = `wall-${Date.now().toString(36).slice(-4)}${draft.walls.length + 1}`;
    const next: WallModification = {
      id,
      roomId: seg.roomId,
      label: kind === "demolish" ? `Demolish #${draft.walls.length + 1}` : `New Partition #${draft.walls.length + 1}`,
      p1: seg.p1,
      p2: seg.p2,
      thicknessMm: kind === "demolish" ? 120 : 120,
      heightM: ceilingH,
      kind,
      isLoadBearing: false,
      material: kind === "demolish" ? "brick" : "light_partition",
    };
    updateDraft((prev) => ({ ...prev, walls: [...prev.walls, next] }));
  };

  const updateWall = (id: string, patch: Partial<WallModification>) => {
    updateDraft((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    }));
  };

  const resizeWallLength = (w: WallModification, nextLenM: number) => {
    const cur = wallLengthM(w) || 1;
    const ux = (w.p2.x - w.p1.x) / cur;
    const uz = (w.p2.z - w.p1.z) / cur;
    const clamped = Math.max(0.4, Math.min(12, nextLenM));
    updateWall(w.id, {
      p2: { x: +(w.p1.x + ux * clamped).toFixed(2), z: +(w.p1.z + uz * clamped).toFixed(2) },
    });
  };

  const removeWall = (id: string) => {
    updateDraft((prev) => ({ ...prev, walls: prev.walls.filter((w) => w.id !== id) }));
  };

  // Structural element actions
  const addStructural = (kind: StructuralElementKind) => {
    const room =
      (kind === "flue" ? fp.rooms.find((r) => r.kind === "kitchen") : undefined) ??
      (kind === "pipe_shaft" || kind === "wall_niche" ? fp.rooms.find((r) => r.kind === "bathroom") : undefined) ??
      fp.rooms.find((r) => r.kind === "living") ??
      fp.rooms[0];
    const c = room ? roomInterior(room.polygon) : { x: 0, z: 0 };
    const id = `st-${Date.now().toString(36).slice(-4)}${draft.structural.length + 1}`;
    const el: StructuralElement = {
      id,
      roomId: room?.id,
      label: STRUCTURAL_KIND_LABEL[kind][lang],
      kind,
      x: +c.x.toFixed(2),
      z: +c.z.toFixed(2),
      widthMm: kind === "arch_doorway" ? 1100 : kind === "wall_niche" ? 600 : kind === "flue" ? 450 : 350,
      depthMm: kind === "wall_niche" ? 140 : kind === "arch_doorway" ? 180 : 350,
      heightMm: kind === "wall_niche" ? 900 : kind === "arch_doorway" ? 2250 : Math.round(ceilingH * 1000),
      ...(kind === "wall_niche" ? { sillHeightMm: 1000, shelfCount: 2, ledBacklight: true } : {}),
      ...(kind === "arch_doorway" ? { archRadiusMm: 550, archSpringHeightMm: 1700 } : {}),
      ...(kind === "pipe_shaft" || kind === "flue" ? { soundproofWrap: true } : {}),
    };
    updateDraft((prev) => ({ ...prev, structural: [...prev.structural, el] }));
  };

  const updateStructural = (id: string, patch: Partial<StructuralElement>) => {
    updateDraft((prev) => ({
      ...prev,
      structural: prev.structural.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const removeStructural = (id: string) => {
    updateDraft((prev) => ({ ...prev, structural: prev.structural.filter((s) => s.id !== id) }));
  };

  const autoFillStructural = () => {
    const suggested = suggestStructuralForFloorplan(fp, ceilingH);
    updateDraft((prev) => ({ ...prev, structural: suggested }));
  };

  // Floor border & magnetic track actions
  const addBorder = () => {
    const targetRoom =
      fp.rooms.find((r) => r.kind === "living" && !draft.floorBorders.some((b) => b.roomId === r.id)) ??
      fp.rooms[0];
    if (!targetRoom) return;
    const next: FloorBorderSpec = {
      id: `fb-${Date.now().toString(36).slice(-4)}`,
      roomId: targetRoom.id,
      style: "border_line",
      widthMm: 120,
      color: "#1e293b",
      insetMm: 300,
    };
    updateDraft((prev) => ({ ...prev, floorBorders: [...prev.floorBorders, next] }));
  };

  const updateBorder = (id: string, patch: Partial<FloorBorderSpec>) => {
    updateDraft((prev) => ({
      ...prev,
      floorBorders: prev.floorBorders.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    }));
  };

  const removeBorder = (id: string) => {
    updateDraft((prev) => ({ ...prev, floorBorders: prev.floorBorders.filter((b) => b.id !== id) }));
  };

  const addTrack = () => {
    const targetRoom = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
    if (!targetRoom) return;
    const c = roomInterior(targetRoom.polygon);
    const next: MagneticTrackSpec = {
      id: `mt-${Date.now().toString(36).slice(-4)}`,
      roomId: targetRoom.id,
      path: [
        { x: +(c.x - 1.5).toFixed(2), z: +(c.z - 0.8).toFixed(2) },
        { x: +(c.x + 1.5).toFixed(2), z: +(c.z - 0.8).toFixed(2) },
        { x: +(c.x + 1.5).toFixed(2), z: +(c.z + 0.8).toFixed(2) },
      ],
      fixtureCount: 6,
      flushMount: true,
      curvedSoffit: false,
      wattsPerFixture: 12,
    };
    updateDraft((prev) => ({ ...prev, magneticTracks: [...prev.magneticTracks, next] }));
  };

  const updateTrack = (id: string, patch: Partial<MagneticTrackSpec>) => {
    updateDraft((prev) => ({
      ...prev,
      magneticTracks: prev.magneticTracks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
  };

  const removeTrack = (id: string) => {
    updateDraft((prev) => ({ ...prev, magneticTracks: prev.magneticTracks.filter((t) => t.id !== id) }));
  };

  const handleSave = async () => {
    if (locked) return;
    savingSelfRef.current = true;
    setSaveState("saving");
    const ok = await onSave(draft);
    if (!ok) savingSelfRef.current = false;
    setSaveState(ok ? "saved" : "error");
  };

  const headerStatus: PanelStatus =
    saveState === "saving" ? "saving" : saveState === "saved" ? "saved" : saveState === "error" ? "error" : dirty ? "unsaved" : "idle";

  const curCode = bom.currency;
  const blockedIssues = bom.demolition.issues.filter((i) => i.level === "blocked");
  const warnIssues = bom.demolition.issues.filter((i) => i.level === "warn");

  return (
    <div className="reno-panel" data-testid="renovation-panel">
      <div className="soft-card">
        <PanelHeader
          title={R.title[lang]}
          subtitle={R.sub[lang]}
          status={headerStatus}
          lang={lang}
          actions={
            <button
              type="button"
              className="btn-pill primary small"
              disabled={locked || saveState === "saving" || !dirty}
              data-testid="reno-save-btn"
              onClick={() => void handleSave()}
            >
              {saveState === "saving" ? R.saving[lang] : R.save[lang]}
            </button>
          }
        />

        <SegmentedTabs
          value={subTab}
          onChange={setSubTab}
          ariaLabel={R.title[lang]}
          compact
          columns={2}
          items={[
            {
              id: "walls",
              label: R.tabWalls[lang],
              badge: draft.walls.length,
              badgeTone: blockedIssues.length > 0 ? "risk" : "plain",
              testId: "reno-sub-walls",
            },
            { id: "structure", label: R.tabStruct[lang], badge: draft.structural.length, testId: "reno-sub-structure" },
            { id: "decor", label: R.tabDecor[lang], badge: draft.floorBorders.length + draft.magneticTracks.length, testId: "reno-sub-decor" },
            { id: "bom", label: R.tabBom[lang], testId: "reno-sub-bom" },
          ]}
        />

        {onOpenWallEditor && (
          <div className="kj-wall-entry-banner">
            <div className="kj-wall-entry-copy">
              <strong>{lang === "en" ? "Free Wall Drag & Room Merge/Split" : "自由改墙 / 改尺寸 · 联动 3D 重算"}</strong>
              <span>
                {lang === "en"
                  ? "Drag walls, type exact mm, knock down non-load-bearing walls & recalculate 3D, tiling & budget."
                  : "直接拖墙推拉毫米、打通非承重墙合并房间或隔墙拆分，一键同步 3D 墙体、净面积、铺砖与总预算。"}
              </span>
            </div>
            <button
              type="button"
              className="btn-pill primary small"
              data-testid="reno-open-wall-editor-btn"
              onClick={onOpenWallEditor}
            >
              📐 {lang === "en" ? "Edit Walls" : "自由改墙 / 改尺寸"}
            </button>
          </div>
        )}

        {/* Interactive 2D Red/Blue Demolition & Architectural Overlay SVG */}
        <div className="reno-svg-card">
          <RenovationPlanSvg fp={fp} settings={draft} lang={lang} units={units} editableWalls={editableWalls} />
          <div className="reno-legend muted tiny">
            <span><b className="kj-wall-swatch-solid" />{STRUCTURAL_LEGEND_COPY.loadBearing[lang]}</span>
            <span><b className="kj-wall-swatch-hollow" />{STRUCTURAL_LEGEND_COPY.partition[lang]}</span>
            <span><i style={{ background: "#EF4444" }} />{R.legendDemo[lang]}</span>
            <span><i style={{ background: "#2563EB" }} />{R.legendNew[lang]}</span>
          </div>
        </div>

        {/* Immediate Structural Prohibition Alert when clicking a Load-Bearing / Shelter / Counterweight Wall */}
        {structuralBlockMsg && (
          <div className="reno-safety-alert" role="alert" data-testid="reno-structural-block-alert">
            <div className="row-between">
              <b>🔒 {R.safetyLockBanner[lang]}</b>
              <button type="button" className="icon-btn" onClick={() => setStructuralBlockMsg(null)} aria-label="Close">×</button>
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 12, lineHeight: 1.5 }}>{structuralBlockMsg}</p>
          </div>
        )}

        {/* Load-Bearing Safety Lock Alert Banner */}
        {blockedIssues.length > 0 && (
          <div className="reno-safety-alert" role="alert" data-testid="reno-safety-lock-alert">
            <b>🔒 {R.safetyLockBanner[lang]} ({blockedIssues.length})</b>
            <ul>
              {blockedIssues.map((iss, idx) => (
                <li key={`${iss.wallId}-${idx}`}>{iss.message[lang]}</li>
              ))}
            </ul>
          </div>
        )}

        {warnIssues.length > 0 && (
          <div className="reno-warn-alert" role="status">
            <ul>
              {warnIssues.map((iss, idx) => (
                <li key={`${iss.wallId}-${idx}`}>⚠ {iss.message[lang]}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* TAB 1: RED/BLUE WALL DEMOLITION & RECONSTRUCTION */}
      {subTab === "walls" && (
        <div className="soft-card reno-section">
          {/* Real Interior Shared Partition Walls (One-Click 2D/3D Demolition vs Hard Structural Lock) */}
          {interiorSharedWalls.length > 0 && (
            <div className="reno-shared-walls" data-testid="reno-shared-walls-list">
              <div className="reno-shared-walls-head">
                <strong className="small">{R.sharedWallsTitle[lang]}</strong>
                <span className="muted tiny">
                  {interiorSharedWalls.filter((w) => w.canMerge).length} {lang === "en" ? "removable" : "面可打通"} ·{" "}
                  {interiorSharedWalls.filter((w) => w.isLoadBearing).length} {lang === "en" ? "protected" : "面禁拆"}
                </span>
              </div>
              <div className="reno-shared-wall-rows">
                {interiorSharedWalls.map((w) => {
                  const tag =
                    w.structuralKind === "shelter"
                      ? R.shelterTag[lang]
                      : w.structuralKind === "counterweight"
                        ? R.counterweightTag[lang]
                        : w.isLoadBearing
                          ? R.bearingTag[lang]
                          : R.partitionTag[lang];
                  return (
                    <div
                      key={w.id}
                      className={`reno-shared-wall-row${w.isLoadBearing ? " is-bearing" : " is-partition"}`}
                      data-testid={`reno-shared-wall-${w.id}`}
                    >
                      <div className="reno-shared-wall-meta">
                        <b>{w.label[lang]}</b>
                        <span className="muted tiny">
                          {w.lengthMm} mm · {w.isLoadBearing ? "🔒 " : "▭ "}
                          {tag}
                        </span>
                      </div>
                      {w.isLoadBearing ? (
                        <button
                          type="button"
                          className="btn-pill ghost small reno-wall-locked-btn"
                          data-testid={`reno-locked-wall-${w.id}`}
                          onClick={() => void handleRealDemolishWall(w)}
                        >
                          🔒 {R.lockedBtn[lang]}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-pill primary small"
                          disabled={demolishingWallId === w.id}
                          data-testid={`reno-demolish-wall-${w.id}`}
                          onClick={() => void handleRealDemolishWall(w)}
                        >
                          🔨 {demolishingWallId === w.id ? R.saving[lang] : R.demolishMergeBtn[lang]}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="reno-action-row">
            <button
              type="button"
              className="btn-pill ghost small reno-btn-red"
              disabled={locked}
              data-testid="reno-add-demolish"
              onClick={() => addWall("demolish")}
            >
              {R.addDemolish[lang]}
            </button>
            <button
              type="button"
              className="btn-pill ghost small reno-btn-blue"
              disabled={locked}
              data-testid="reno-add-build"
              onClick={() => addWall("build_new")}
            >
              {R.addNewWall[lang]}
            </button>
          </div>

          {draft.walls.length === 0 ? (
            <p className="muted small">{R.emptyWalls[lang]}</p>
          ) : (
            <div className="reno-item-list">
              {draft.walls.map((w) => {
                const lenM = wallLengthM(w);
                const isBlocked = w.kind === "demolish" && w.isLoadBearing;
                return (
                  <div
                    key={w.id}
                    className={`reno-item-card ${w.kind === "demolish" ? "is-red" : "is-blue"}${isBlocked ? " is-blocked" : ""}`}
                    data-testid={`reno-wall-card-${w.id}`}
                  >
                    <div className="row-between">
                      <div className="reno-item-title">
                        <span className={`chip ${isBlocked ? "risk" : w.kind === "demolish" ? "warn" : "ok"}`}>
                          {isBlocked ? `🔒 ${R.blockedBadge[lang]}` : WALL_EDIT_KIND_LABEL[w.kind][lang]}
                        </span>
                        <b className="small">{fmtRoomLen(lenM, units)} × {fmtRoomLen(w.heightM, units)}</b>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={locked}
                        aria-label={R.remove[lang]}
                        onClick={() => removeWall(w.id)}
                      >
                        ×
                      </button>
                    </div>

                    <div className="reno-form-grid">
                      <label className="field">
                        <span>{R.wallKind[lang]}</span>
                        <select
                          value={w.kind}
                          disabled={locked}
                          onChange={(e) => updateWall(w.id, { kind: e.target.value as WallEditKind })}
                        >
                          {WALL_EDIT_KINDS.map((k) => (
                            <option key={k} value={k}>{WALL_EDIT_KIND_LABEL[k][lang]}</option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span>{R.wallMat[lang]}</span>
                        <select
                          value={w.material}
                          disabled={locked}
                          onChange={(e) => updateWall(w.id, { material: e.target.value as WallMaterial })}
                        >
                          {WALL_MATERIALS.map((m) => (
                            <option key={m} value={m}>{WALL_MATERIAL_LABEL[m][lang]}</option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span>{R.wallLen[lang]} · <b>{fmtRoomLen(lenM, units)}</b></span>
                        <input
                          type="range"
                          min={0.5}
                          max={6.0}
                          step={0.1}
                          value={Number(lenM.toFixed(1))}
                          disabled={locked}
                          onChange={(e) => resizeWallLength(w, Number(e.target.value))}
                        />
                      </label>
                      <label className="field">
                        <span>{R.wallThick[lang]} ({w.thicknessMm}mm)</span>
                        <input
                          type="number"
                          min={60}
                          max={300}
                          step={10}
                          value={w.thicknessMm}
                          disabled={locked}
                          onChange={(e) => updateWall(w.id, { thicknessMm: Number(e.target.value) })}
                        />
                      </label>
                    </div>

                    <label className="reno-checkbox-row">
                      <input
                        type="checkbox"
                        checked={w.isLoadBearing}
                        disabled={locked}
                        data-testid={`reno-bearing-toggle-${w.id}`}
                        onChange={(e) => updateWall(w.id, { isLoadBearing: e.target.checked, thicknessMm: e.target.checked ? Math.max(200, w.thicknessMm) : w.thicknessMm })}
                      />
                      <span>🔒 {R.loadBearing[lang]}</span>
                    </label>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: STRUCTURAL ELEMENTS (COLUMNS / FLUES / PIPE SHAFTS / ARCHES / NICHES) */}
      {subTab === "structure" && (
        <div className="soft-card reno-section">
          <div className="reno-action-row">
            <button
              type="button"
              className="btn-pill ghost small"
              disabled={locked}
              data-testid="reno-auto-struct"
              onClick={autoFillStructural}
            >
              ✨ {R.autoStruct[lang]}
            </button>
            <select
              className="cab-preset-select"
              value=""
              disabled={locked}
              aria-label={R.addStruct[lang]}
              data-testid="reno-add-struct-select"
              onChange={(e) => {
                if (e.target.value) addStructural(e.target.value as StructuralElementKind);
              }}
            >
              <option value="" disabled>{R.addStruct[lang]}</option>
              {STRUCTURAL_ELEMENT_KINDS.map((k) => (
                <option key={k} value={k}>{STRUCTURAL_KIND_LABEL[k][lang]}</option>
              ))}
            </select>
          </div>

          {draft.structural.length === 0 ? (
            <p className="muted small">{R.emptyStruct[lang]}</p>
          ) : (
            <div className="reno-item-list">
              {draft.structural.map((el) => (
                <div key={el.id} className="reno-item-card" data-testid={`reno-struct-card-${el.id}`}>
                  <div className="row-between">
                    <div className="reno-item-title">
                      <span className="chip plain">{STRUCTURAL_KIND_LABEL[el.kind][lang]}</span>
                      <small className="muted">{fmtLen(el.widthMm / 1000, units)} × {fmtLen(el.depthMm / 1000, units)}</small>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={locked}
                      aria-label={R.remove[lang]}
                      onClick={() => removeStructural(el.id)}
                    >
                      ×
                    </button>
                  </div>

                  <div className="reno-form-grid">
                    <label className="field">
                      <span>{R.room[lang]}</span>
                      <select
                        value={el.roomId ?? ""}
                        disabled={locked}
                        onChange={(e) => updateStructural(el.id, { roomId: e.target.value || undefined })}
                      >
                        {fp.rooms.map((rm) => (
                          <option key={rm.id} value={rm.id}>{rm.name[lang]}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>{R.width[lang]} (mm)</span>
                      <input
                        type="number"
                        min={150}
                        max={3000}
                        step={20}
                        value={el.widthMm}
                        disabled={locked}
                        onChange={(e) => updateStructural(el.id, { widthMm: Number(e.target.value) })}
                      />
                    </label>
                    <label className="field">
                      <span>{R.depth[lang]} (mm)</span>
                      <input
                        type="number"
                        min={100}
                        max={1000}
                        step={20}
                        value={el.depthMm}
                        disabled={locked}
                        onChange={(e) => updateStructural(el.id, { depthMm: Number(e.target.value) })}
                      />
                    </label>
                    <label className="field">
                      <span>{R.height[lang]} (mm)</span>
                      <input
                        type="number"
                        min={300}
                        max={3600}
                        step={50}
                        value={el.heightMm}
                        disabled={locked}
                        onChange={(e) => updateStructural(el.id, { heightMm: Number(e.target.value) })}
                      />
                    </label>

                    {el.kind === "arch_doorway" && (
                      <>
                        <label className="field">
                          <span>{R.archRadius[lang]} (mm)</span>
                          <input
                            type="number"
                            min={200}
                            max={2000}
                            step={25}
                            value={el.archRadiusMm ?? Math.round(el.widthMm / 2)}
                            disabled={locked}
                            onChange={(e) => updateStructural(el.id, { archRadiusMm: Number(e.target.value) })}
                          />
                        </label>
                        <label className="field">
                          <span>{R.archSpring[lang]} (mm)</span>
                          <input
                            type="number"
                            min={1200}
                            max={2400}
                            step={50}
                            value={el.archSpringHeightMm ?? Math.max(1400, el.heightMm - Math.round(el.widthMm / 2))}
                            disabled={locked}
                            onChange={(e) => updateStructural(el.id, { archSpringHeightMm: Number(e.target.value) })}
                          />
                        </label>
                      </>
                    )}

                    {el.kind === "wall_niche" && (
                      <label className="field">
                        <span>{R.shelves[lang]}</span>
                        <input
                          type="number"
                          min={0}
                          max={5}
                          value={el.shelfCount ?? 2}
                          disabled={locked}
                          onChange={(e) => updateStructural(el.id, { shelfCount: Number(e.target.value) })}
                        />
                      </label>
                    )}
                  </div>

                  {el.kind === "wall_niche" && (
                    <label className="reno-checkbox-row">
                      <input
                        type="checkbox"
                        checked={Boolean(el.ledBacklight)}
                        disabled={locked}
                        onChange={(e) => updateStructural(el.id, { ledBacklight: e.target.checked })}
                      />
                      <span>✨ {R.ledBacklight[lang]}</span>
                    </label>
                  )}

                  {(el.kind === "pipe_shaft" || el.kind === "flue") && (
                    <label className="reno-checkbox-row">
                      <input
                        type="checkbox"
                        checked={el.soundproofWrap !== false}
                        disabled={locked}
                        onChange={(e) => updateStructural(el.id, { soundproofWrap: e.target.checked })}
                      />
                      <span>🛡 {R.soundproofWrap[lang]}</span>
                    </label>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: FLOOR BORDERS & RECESSED MAGNETIC TRACKS */}
      {subTab === "decor" && (
        <div className="soft-card reno-section">
          <div className="reno-action-row">
            <button type="button" className="btn-pill ghost small" disabled={locked} data-testid="reno-add-border" onClick={addBorder}>
              {R.addBorder[lang]}
            </button>
            <button type="button" className="btn-pill ghost small" disabled={locked} data-testid="reno-add-track" onClick={addTrack}>
              {R.addTrack[lang]}
            </button>
          </div>

          {draft.floorBorders.length === 0 && draft.magneticTracks.length === 0 && (
            <p className="muted small">{R.emptyDecor[lang]}</p>
          )}

          {draft.floorBorders.length > 0 && (
            <div className="reno-item-list">
              {draft.floorBorders.map((b) => (
                <div key={b.id} className="reno-item-card">
                  <div className="row-between">
                    <span className="chip plain">{FLOOR_BORDER_STYLE_LABEL[b.style][lang]}</span>
                    <button type="button" className="icon-btn" disabled={locked} onClick={() => removeBorder(b.id)}>×</button>
                  </div>
                  <div className="reno-form-grid">
                    <label className="field">
                      <span>{R.room[lang]}</span>
                      <select value={b.roomId} disabled={locked} onChange={(e) => updateBorder(b.id, { roomId: e.target.value })}>
                        {fp.rooms.map((rm) => <option key={rm.id} value={rm.id}>{rm.name[lang]}</option>)}
                      </select>
                    </label>
                    <label className="field">
                      <span>{R.borderStyle[lang]}</span>
                      <select value={b.style} disabled={locked} onChange={(e) => updateBorder(b.id, { style: e.target.value as FloorBorderStyle })}>
                        {FLOOR_BORDER_STYLES.map((st) => <option key={st} value={st}>{FLOOR_BORDER_STYLE_LABEL[st][lang]}</option>)}
                      </select>
                    </label>
                    <label className="field">
                      <span>{R.borderWidth[lang]} ({b.widthMm}mm)</span>
                      <input
                        type="number"
                        min={80}
                        max={1400}
                        step={20}
                        value={b.widthMm}
                        disabled={locked}
                        onChange={(e) => updateBorder(b.id, { widthMm: Number(e.target.value) })}
                      />
                    </label>
                  </div>
                  <div className="tiling-swatches" style={{ marginTop: 6 }}>
                    <span className="muted tiny">{R.borderColor[lang]}</span>
                    {BORDER_SWATCHES.map((col) => (
                      <button
                        key={col}
                        type="button"
                        className={`tiling-swatch${b.color.toLowerCase() === col.toLowerCase() ? " on" : ""}`}
                        style={{ background: col }}
                        disabled={locked}
                        aria-label={col}
                        onClick={() => updateBorder(b.id, { color: col })}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {draft.magneticTracks.length > 0 && (
            <div className="reno-item-list" style={{ marginTop: 8 }}>
              {draft.magneticTracks.map((t) => (
                <div key={t.id} className="reno-item-card">
                  <div className="row-between">
                    <span className="chip ok">⚡ {R.kpiTrack[lang]} · {t.fixtureCount}×</span>
                    <button type="button" className="icon-btn" disabled={locked} onClick={() => removeTrack(t.id)}>×</button>
                  </div>
                  <div className="reno-form-grid">
                    <label className="field">
                      <span>{R.room[lang]}</span>
                      <select value={t.roomId} disabled={locked} onChange={(e) => updateTrack(t.id, { roomId: e.target.value })}>
                        {fp.rooms.map((rm) => <option key={rm.id} value={rm.id}>{rm.name[lang]}</option>)}
                      </select>
                    </label>
                    <label className="field">
                      <span>{R.fixtures[lang]}</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={t.fixtureCount}
                        disabled={locked}
                        onChange={(e) => updateTrack(t.id, { fixtureCount: Number(e.target.value) })}
                      />
                    </label>
                  </div>
                  <div className="reno-check-group">
                    <label className="reno-checkbox-row">
                      <input type="checkbox" checked={t.flushMount} disabled={locked} onChange={(e) => updateTrack(t.id, { flushMount: e.target.checked })} />
                      <span>{R.flushMount[lang]}</span>
                    </label>
                    <label className="reno-checkbox-row">
                      <input type="checkbox" checked={Boolean(t.curvedSoffit)} disabled={locked} onChange={(e) => updateTrack(t.id, { curvedSoffit: e.target.checked })} />
                      <span>{R.curvedSoffit[lang]}</span>
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: LIVE DEMOLITION, MASONRY & DECOR BOM */}
      {subTab === "bom" && (
        <div className="soft-card reno-section" data-testid="reno-bom-view">
          <MetricStrip
            items={[
              {
                label: R.kpiDemoArea[lang],
                value: fmtArea(bom.demolition.demolishAreaM2, units),
                sub: bom.safetyBlockedCount > 0 ? `🔒 ${bom.safetyBlockedCount} ${R.blockedBadge[lang]}` : undefined,
                tone: bom.safetyBlockedCount > 0 ? "risk" : "default",
              },
              {
                label: R.kpiRubble[lang],
                value: `${bom.demolition.rubbleBags} ${R.bagsUnit[lang]}`,
                sub: `${bom.demolition.haulageTrips} ${R.tripsUnit[lang]}`,
              },
              {
                label: R.kpiNewWall[lang],
                value: fmtArea(bom.demolition.newWallAreaM2, units),
                sub: `${R.kpiPlaster[lang]} ${fmtArea(bom.demolition.plasteringAreaM2, units)}`,
              },
              {
                label: R.kpiTrack[lang],
                value: fmtRoomLen(bom.decor.trackRailM, units),
                sub: bom.decor.recommendedDriverWatts > 0 ? `${bom.decor.recommendedDriverWatts}W 48V` : undefined,
              },
              {
                label: R.kpiTotal[lang],
                value: `${money(curCode, bom.totalLowLocal)}–${money(curCode, bom.totalHighLocal)}`,
                sub: `¥${Math.round(bom.totalCostCny).toLocaleString("en")} base`,
                tone: "ok",
              },
            ]}
          />

          <CollapsibleAdvanced title={R.explainTitle[lang]} badge={bom.explain.length + bom.structural.notes.length + bom.decor.notes.length} defaultOpen>
            <ul className="reno-explain-list">
              {bom.explain.map((line, i) => (
                <li key={`ex-${i}`}>{line[lang]}</li>
              ))}
              {bom.structural.notes.map((n, i) => (
                <li key={`sn-${i}`} className="muted">{n[lang]}</li>
              ))}
              {bom.decor.notes.map((n, i) => (
                <li key={`dn-${i}`} className="muted">{n[lang]}</li>
              ))}
            </ul>
          </CollapsibleAdvanced>
        </div>
      )}
    </div>
  );
}
