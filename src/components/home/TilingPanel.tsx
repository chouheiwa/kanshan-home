"use client";

// C-end homeowner tiling & flooring studio: interactive 2D tile layout overlay, per-room material/size/pattern picker,
// door-joint toggle (通铺/过门石/对缝/压边条), one-click deterministic origin optimizer, wall-elevation tiling + MEP drill holes,
// and live offcut-reusing BOM in all 4 languages + metric/imperial units.
import { useEffect, useMemo, useRef, useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import { electricalPlan } from "@/lib/home/electric/plan";
import { plumbingPlan } from "@/lib/home/plumbing/plan";
import {
  DOOR_JOINTS,
  DOOR_JOINT_LABEL,
  FLOOR_PRESETS,
  MATERIAL_LABEL,
  PATTERN_LABEL,
  TILING_MATERIALS,
  TILING_PATTERNS,
  WALL_PRESETS,
  WALL_TILING_PATTERNS,
  defaultRoomFloorTiling,
  defaultTilingSettings,
  defaultWallFaceTiling,
  findTilingPreset,
  floorFromPreset,
  fmtTileSize,
  optimizeAllOrigins,
  tilingPlan,
  wallFromPreset,
  type DoorJoint,
  type RoomFloorTiling,
  type TilingMaterial,
  type TilingPattern,
  type TilingSettings,
  type WallFaceTiling,
  type WallTilingPattern,
} from "@/lib/home/tiling";
import type { CatalogItem, Design, I18n, Lang, Units } from "@/lib/home/types";
import { fmtArea, fmtRoomLen, fmtVolume, unitsOf } from "@/lib/home/units";
import { CollapsibleAdvanced, PanelHeader, SegmentedTabs, type PanelStatus } from "./PanelPrimitives";
import { PlanDiagram, type Drawing } from "./PlanTools";

const C = {
  panelTitle: tr("Tiling & Material Takeoff", "全屋铺砖与算料", "全屋鋪磚與算料", "タイル割付・積算"),
  panelSub: tr(
    "Pick floor & wall tiles per room, eliminate narrow slivers, and auto-calculate boxes & grout.",
    "按房间选瓷砖地板规格与铺法，一键优排消除窄条砖并自动算出采购箱数与美缝。",
    "按房間揀瓷磚地板規格與鋪法，一鍵優排消除窄條磚並自動計出採購箱數與美縫。",
    "部屋ごとにタイル仕様と割付を選び、端材を最適化して箱数・目地を自動算出します。",
  ),
  advTitle: tr("Grout, wastage & start-point fine tuning", "进阶施工参数（缝宽/损耗/起铺点）", "進階施工參數（縫寬/損耗/起鋪點）", "目地・ロス率・割付起点（詳細）"),
  tabFloor: tr("Floor", "地面排砖", "地面排磚", "床タイル"),
  tabWall: tr("Wall tiles", "墙砖打孔", "牆磚開孔", "壁・穴あけ"),
  tabBom: tr("BOM", "算料清单", "算料清單", "算料BOM"),
  optimize: tr("Optimize origin", "一键优排省砖", "一鍵優排慳磚", "割付を自動最適化"),
  resetDefaults: tr("Smart defaults", "智能配砖", "智能配磚", "標準プリセット"),
  save: tr("Save tiling", "保存铺贴方案", "儲存鋪貼方案", "割付を保存"),
  saving: tr("Saving…", "保存中…", "儲存緊…", "保存中…"),
  saved: tr("Saved", "已保存", "已儲存", "保存済み"),
  unsaved: tr("Unsaved changes", "有未保存更改", "有未儲存更改", "未保存の変更あり"),
  failed: tr("Could not save", "保存失败", "儲存失敗", "保存できませんでした"),
  optSummary: tr("Slivers", "窄条砖", "窄條磚", "細幅カット"),
  legendFull: tr("Full tile", "整砖", "整磚", "定尺"),
  legendCut: tr("Cut piece", "裁切砖", "裁切磚", "カット"),
  legendSliver: tr("Narrow sliver", "窄条（建议优排）", "窄條（建議優排）", "細幅（要最適化）"),
  legendDoor: tr("Door joint", "门口衔接", "門口銜接", "出入口の見切り"),
  roomSpec: tr("Room flooring", "当前房间铺贴", "目前房間鋪貼", "選択中の部屋の床"),
  preset: tr("Preset", "常用规格", "常用規格", "プリセット"),
  material: tr("Material", "材质", "材質", "素材"),
  pattern: tr("Pattern", "铺法", "鋪法", "貼り方"),
  tileW: tr("Width (mm)", "砖宽 (mm)", "磚闊 (mm)", "幅 (mm)"),
  tileH: tr("Length (mm)", "砖长 (mm)", "磚長 (mm)", "長さ (mm)"),
  groutMm: tr("Grout (mm)", "砖缝 (mm)", "磚縫 (mm)", "目地幅 (mm)"),
  groutColor: tr("Grout colour", "美缝颜色", "美縫顏色", "目地色"),
  baseColor: tr("Surface colour", "砖面颜色", "磚面顏色", "ベース色"),
  wastage: tr("Wastage %", "损耗 %", "損耗 %", "ロス率 %"),
  skirting: tr("Include skirting", "计入踢脚线", "計入腳線", "巾木を含める"),
  origin: tr("Origin nudge", "起铺点微调", "起鋪點微調", "起点微調整"),
  doorJoints: tr("Doorway transitions", "门口衔接方式", "門口銜接方式", "部屋間の見切り"),
  noInteriorDoors: tr("No interior doorways detected.", "未检测到室内连通门洞。", "未檢測到室內連通門洞。", "室内の出入口がありません。"),
  continuousHint: tr("Merged continuous paving — doorway tiles are never double-counted.", "已启用跨房通铺，门口骑缝砖自动去重不重复算料。", "已啟用跨房通鋪，門口騎縫磚自動去重唔重複算料。", "連続貼り適用中（出入口のタイル重複を自動除外）。"),
  roomLabel: tr("Room", "房间", "房間", "部屋"),
  wallLabel: tr("Wall face", "墙面", "牆面", "壁面"),
  enableWall: tr("Tile this room's walls", "启用此房间墙面贴砖", "啟用呢間房牆面貼磚", "この部屋の壁タイルを有効化"),
  wallHeight: tr("Tiled height (m)", "贴砖高度区间 (m)", "貼磚高度區間 (m)", "施工高さ範囲 (m)"),
  drillHoles: tr("MEP drill holes", "水钻打孔点位", "水鑽開孔點位", "設備穴あけ箇所"),
  noWallEnabled: tr("Wall tiling is off for this room. Enable it above (recommended for bathrooms & kitchens).", "该房间当前未启用墙砖。可在上方开启（厨卫默认开启）。", "呢間房目前未開牆磚。可喺上方開啟（廚衛預設開啟）。", "この部屋の壁タイルはオフです。上で有効にできます（浴室・キッチン推奨）。"),
  noDrills: tr("No electrical sockets or plumbing pipes intersect tiled area on this wall.", "这面墙的贴砖区域内暂无需打孔的水电点位。", "呢幅牆貼磚區域內暫無需開孔嘅水電點位。", "この壁のタイル施工範囲に穴あけ対象の設備はありません。"),
  kpiBuyArea: tr("Total buy area", "建议采购总面积", "建議採購總面積", "購入目安面積"),
  kpiTilesBoxes: tr("Tiles / Boxes", "采购片数 / 箱数", "採購塊數 / 箱數", "購入枚数 / 箱数"),
  kpiSaved: tr("Offcuts reused", "余料复用省砖", "餘料復用慳磚", "端材再利用"),
  kpiGroutAdh: tr("Grout / Adhesive", "美缝 / 瓷砖胶", "美縫 / 瓷磚膠", "目地材 / 接着剤"),
  kpiTrimDrill: tr("Skirting / Doors / Drills", "踢脚线 / 门口 / 打孔", "腳線 / 門口 / 開孔", "巾木 / 見切り / 穴あけ"),
  kpiFreight: tr("Est. weight / CBM", "预估重量 / 体积", "預估重量 / 體積", "推定重量 / 体積"),
  colCode: tr("Code", "编号", "編號", "コード"),
  colSpec: tr("Material & size", "材质与规格", "材質與規格", "素材・寸法"),
  colNet: tr("Net area", "净面积", "淨面積", "正味面積"),
  colFullCut: tr("Full / Cut", "整砖 / 裁切", "整磚 / 裁切", "定尺 / カット"),
  colSaved: tr("Reused", "省砖", "慳磚", "再利用"),
  colBuy: tr("Buy (incl. waste)", "采购（含损耗）", "採購（含損耗）", "購入（ロス込）"),
  colBoxes: tr("Boxes", "箱数", "箱數", "箱数"),
  colGrout: tr("Grout", "美缝", "美縫", "目地"),
  howCalc: tr("Calculation breakdown", "算料明细说明", "算料明細說明", "積算の内訳"),
  caution: tr(
    "Deterministic geometric takeoff with 2D offcut reuse. Confirm exact box packing & site levelling with your supplier before ordering.",
    "由确定性几何引擎 + 二维余料复用算法计算。下单前请与瓷砖商家核对每箱实装片数与现场找平情况。",
    "由確定性幾何引擎 + 二維餘料復用算法計算。落單前請同瓷磚商核對每箱實裝塊數同現場找平。",
    "幾何計算と端材再利用アルゴリズムによる積算です。発注前にメーカーの梱包入数と現場状況をご確認ください。",
  ),
};

const SWATCHES = ["#e8e3da", "#dfd9cf", "#d4d7d4", "#cca47a", "#8f6346", "#dcd8d0", "#c9c5bc", "#f2efe9"];

const JOINT_BADGE: Record<DoorJoint, { bg: string; fg: string }> = {
  continuous: { bg: "#059669", fg: "#ffffff" },
  threshold: { bg: "#D97706", fg: "#ffffff" },
  align: { bg: "#2563EB", fg: "#ffffff" },
  strip: { bg: "#6c567b", fg: "#ffffff" },
  hard: { bg: "#5b5048", fg: "#ffffff" },
};

type SubTab = "floor" | "wall" | "bom";

type Props = {
  fp: Drawing;
  design: Design;
  lang: Lang;
  catalog: Map<string, CatalogItem>;
  locked: boolean;
  focusRoomId?: string | null; // Stage 9: direct jump from 3D canvas room selection
  onSave: (tiling: TilingSettings) => Promise<boolean>;
  onPreview?: (tiling: TilingSettings) => void;
};

export function TilingPanel({ fp, design, lang, catalog, locked, focusRoomId, onSave, onPreview }: Props) {
  const t = (x: I18n) => x[lang];
  const units: Units = unitsOf(design);
  const [subTab, setSubTab] = useState<SubTab>("floor");
  const [draft, setDraft] = useState<TilingSettings>(() =>
    design.tiling ? structuredClone(design.tiling) : defaultTilingSettings(fp),
  );
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<"saving" | "saved" | "failed" | null>(null);
  const [optFeedback, setOptFeedback] = useState<{ before: number; after: number } | null>(null);
  const [selectedRoomId, setSelectedRoomId] = useState<string>(() => (focusRoomId && fp.rooms.some((r) => r.id === focusRoomId) ? focusRoomId : fp.rooms[0]?.id ?? ""));
  const [selectedWallIdx, setSelectedWallIdx] = useState<number>(0);

  // Stage 9: sync selected room when jumping from 3D canvas context bar
  useEffect(() => {
    if (focusRoomId && fp.rooms.some((r) => r.id === focusRoomId)) {
      setSelectedRoomId(focusRoomId);
      setSubTab("floor");
    }
  }, [focusRoomId, fp.rooms]);

  // Sync draft when design.tiling changes from outside (e.g. AI agent call or floorplan switch)
  const savingSelfRef = useRef(false);
  const tilingKey = JSON.stringify(design.tiling ?? null) + "|" + fp.id;
  useEffect(() => {
    setDraft(design.tiling ? structuredClone(design.tiling) : defaultTilingSettings(fp));
    setDirty(false);
    if (savingSelfRef.current) {
      savingSelfRef.current = false;
    } else {
      setSaveState(null);
    }
    if (!fp.rooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId(fp.rooms[0]?.id ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tilingKey]);

  useEffect(() => {
    onPreview?.(draft);
  }, [draft, onPreview]);

  const elecPlan = useMemo(
    () => electricalPlan({ fp, placements: design.placements, utilityPoints: design.utilityPoints, settings: design.electric, market: design.market, lookup: (id) => catalog.get(id) }),
    [fp, design.placements, design.utilityPoints, design.electric, design.market, catalog],
  );
  const plumbPlan = useMemo(
    () => plumbingPlan({ fp, utilityPoints: design.utilityPoints, settings: design.electric, market: design.market }),
    [fp, design.utilityPoints, design.electric, design.market],
  );

  const plan = useMemo(
    () => tilingPlan({ fp, settings: draft, placements: design.placements, lookup: (id) => catalog.get(id), elecPlan, plumbPlan }),
    [fp, draft, design.placements, catalog, elecPlan, plumbPlan],
  );

  const roomById = useMemo(() => new Map(fp.rooms.map((r) => [r.id, r])), [fp.rooms]);
  const roomName = (id: string) => roomById.get(id)?.name[lang] ?? id;

  const activeRoomId = roomById.has(selectedRoomId) ? selectedRoomId : (fp.rooms[0]?.id ?? "");
  const activeRoom = roomById.get(activeRoomId);
  const activeRoomSpec: RoomFloorTiling | undefined = activeRoom
    ? (plan.settings.rooms?.[activeRoom.id] ?? defaultRoomFloorTiling(activeRoom.kind))
    : undefined;
  const activeRoomResult = plan.rooms.find((r) => r.roomId === activeRoomId);

  const interiorDoors = plan.doors.filter((d) => !!d.roomB);
  const continuousGroups = plan.mergeGroups.filter((g) => g.length > 1);

  const updateDraft = (fn: (cur: TilingSettings) => TilingSettings) => {
    setDraft((cur) => fn(structuredClone(cur)));
    setDirty(true);
    setSaveState(null);
    setOptFeedback(null);
  };

  const patchRoomSpec = (roomId: string, patch: Partial<RoomFloorTiling>) => {
    const room = roomById.get(roomId);
    if (!room) return;
    updateDraft((cur) => {
      cur.rooms = cur.rooms ?? {};
      const prev = cur.rooms[roomId] ?? defaultRoomFloorTiling(room.kind);
      cur.rooms[roomId] = { ...prev, ...patch };
      return cur;
    });
  };

  const patchWallSpec = (roomId: string, patch: Partial<WallFaceTiling>) => {
    const room = roomById.get(roomId);
    if (!room) return;
    updateDraft((cur) => {
      cur.walls = cur.walls ?? {};
      const prev = cur.walls[roomId] ?? defaultWallFaceTiling(room.kind);
      cur.walls[roomId] = { ...prev, ...patch };
      return cur;
    });
  };

  const handleOptimize = () => {
    const res = optimizeAllOrigins(fp, draft);
    setDraft(res.settings);
    setDirty(true);
    setSaveState(null);
    setOptFeedback({ before: res.sliversBefore, after: res.sliversAfter });
  };

  const handleResetDefaults = () => {
    setDraft(defaultTilingSettings(fp));
    setDirty(true);
    setSaveState(null);
    setOptFeedback(null);
  };

  const handleSave = async () => {
    if (locked || saveState === "saving") return;
    setSaveState("saving");
    savingSelfRef.current = true;
    const ok = await onSave(draft);
    if (!ok) savingSelfRef.current = false;
    setSaveState(ok ? "saved" : "failed");
    if (ok) setDirty(false);
  };

  const wallRoomFaces = plan.walls.filter((w) => w.roomId === activeRoomId);
  const activeWallFace = wallRoomFaces.find((w) => w.wallIndex === selectedWallIdx) ?? wallRoomFaces[0] ?? null;
  const activeWallSpec: WallFaceTiling | undefined = activeRoom
    ? (draft.walls?.[activeRoom.id] ?? defaultWallFaceTiling(activeRoom.kind))
    : undefined;

  const { minX, maxX, minZ, maxZ } = fp.bounds;
  const span = Math.max(maxX - minX, maxZ - minZ);
  const totalSlivers = plan.rooms.reduce((s, r) => s + r.sliverCount, 0);

  const tileStatus: PanelStatus =
    saveState === "saving" ? "saving" : saveState === "saved" ? "saved" : saveState === "failed" ? "error" : dirty ? "unsaved" : "idle";

  return (
    <section className="elec-panel tiling-panel">
      <div className="soft-card tiling-toolbar">
        <PanelHeader
          title={t(C.panelTitle)}
          subtitle={t(C.panelSub)}
          status={tileStatus}
          lang={lang}
          actions={
            <button type="button" className="btn-pill primary small" disabled={locked || saveState === "saving" || (!dirty && !!design.tiling)} onClick={() => void handleSave()}>
              {saveState === "saving" ? t(C.saving) : t(C.save)}
            </button>
          }
        />
        <SegmentedTabs
          value={subTab}
          onChange={setSubTab}
          ariaLabel={t(C.tabFloor)}
          compact
          items={[
            { id: "floor", label: t(C.tabFloor), badge: plan.rooms.length },
            { id: "wall", label: t(C.tabWall), badge: plan.bom.drillHoleCount },
            { id: "bom", label: t(C.tabBom), badge: plan.bom.lines.length },
          ]}
        />

        <div className="tiling-actions">
          <button type="button" className="btn-pill ghost small" disabled={locked} onClick={handleOptimize}>
            ✨ {t(C.optimize)}
          </button>
          <button type="button" className="btn-pill ghost small" disabled={locked} onClick={handleResetDefaults}>
            {t(C.resetDefaults)}
          </button>
          {optFeedback && (
            <span className="chip ok" role="status">
              {t(C.optSummary)}: {optFeedback.before} → {optFeedback.after}
            </span>
          )}
        </div>
      </div>

      {subTab === "floor" && (
        <>
          <div className="soft-card elec-card">
            <div className="row-between">
              <div className="tiling-room-pills">
                {fp.rooms.map((r) => {
                  const rr = plan.rooms.find((x) => x.roomId === r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      className={`scope-chip${r.id === activeRoomId ? " active" : ""}`}
                      aria-pressed={r.id === activeRoomId}
                      onClick={() => setSelectedRoomId(r.id)}
                    >
                      {r.name[lang]}
                      {rr && <small> · {rr.specCode}</small>}
                    </button>
                  );
                })}
              </div>
              <span className="muted tiny">
                {fmtArea(plan.bom.totalFloorAreaM2, units)} · {plan.bom.totalBuyTiles} pcs · {t(C.optSummary)} {totalSlivers}
              </span>
            </div>

            <PlanDiagram fp={fp} lang={lang}>
              {/* Tile polygons clipped to every room */}
              {plan.rooms.map((rr) => {
                const isSelected = rr.roomId === activeRoomId;
                return (
                  <g
                    key={rr.roomId}
                    onClick={() => setSelectedRoomId(rr.roomId)}
                    style={{ cursor: "pointer" }}
                    opacity={isSelected ? 1 : 0.78}
                  >
                    {rr.tiles.map((tile) => {
                      const pts = tile.poly.map((p) => `${p.x},${p.z}`).join(" ");
                      const fill = tile.isSliver
                        ? "#f59e0b"
                        : tile.kind === "cut"
                        ? rr.spec.color
                        : rr.spec.color;
                      const fillOpacity = tile.isSliver ? 0.65 : tile.kind === "cut" ? 0.72 : 0.92;
                      return (
                        <polygon
                          key={tile.id}
                          points={pts}
                          fill={fill}
                          fillOpacity={fillOpacity}
                          stroke={tile.isSliver ? "#b45309" : rr.spec.groutColor}
                          strokeWidth={tile.isSliver ? 1.4 : 0.7}
                          vectorEffect="non-scaling-stroke"
                        >
                          <title>{`${roomName(rr.roomId)} · ${rr.specCode} · ${tile.kind === "full" ? t(C.legendFull) : t(C.legendCut)} (${Math.round(tile.widthMm)}×${Math.round(tile.heightMm)} mm)`}</title>
                        </polygon>
                      );
                    })}
                  </g>
                );
              })}

              {/* Highlight selected room outline */}
              {activeRoom && (
                <polygon
                  points={activeRoom.polygon.map((p) => `${p.x},${p.z}`).join(" ")}
                  fill="none"
                  stroke="#2f5233"
                  strokeWidth={2.4}
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
              )}

              {/* Doorway joint indicators */}
              {interiorDoors.map((d) => {
                const st = JOINT_BADGE[d.joint];
                const r = span * 0.015;
                return (
                  <g key={d.doorId}>
                    <circle cx={d.at.x} cy={d.at.z} r={r} fill={st.bg} stroke="#fff" strokeWidth={1.2} vectorEffect="non-scaling-stroke">
                      <title>{`${roomName(d.roomA)} ↔ ${roomName(d.roomB!)} · ${t(DOOR_JOINT_LABEL[d.joint])}`}</title>
                    </circle>
                    <text x={d.at.x} y={d.at.z + r * 0.35} textAnchor="middle" fontSize={r * 1.15} fill={st.fg} pointerEvents="none">
                      {d.joint === "continuous" ? "∞" : d.joint === "threshold" ? "T" : d.joint === "strip" ? "S" : d.joint === "align" ? "=" : "·"}
                    </text>
                  </g>
                );
              })}
            </PlanDiagram>

            <div className="elec-legend small">
              <span><i style={{ background: activeRoomSpec?.color ?? "#e8e3da", border: "1px solid #999" }} />{t(C.legendFull)} ({plan.bom.totalFullTiles})</span>
              <span><i style={{ background: activeRoomSpec?.color ?? "#e8e3da", opacity: 0.55, border: "1px dashed #666" }} />{t(C.legendCut)} ({plan.bom.totalCutTiles})</span>
              <span><i style={{ background: "#c27d38" }} />{t(C.legendSliver)} ({totalSlivers})</span>
              <span><i style={{ background: "#059669" }} />{t(DOOR_JOINT_LABEL.continuous)}</span>
              <span><i style={{ background: "#D97706" }} />{t(DOOR_JOINT_LABEL.threshold)}</span>
            </div>
            {continuousGroups.length > 0 && (
              <p className="muted tiny">
                ✓ {t(C.continuousHint)} ({continuousGroups.map((g) => g.map(roomName).join(" + ")).join(" · ")})
              </p>
            )}
          </div>

          {activeRoom && activeRoomSpec && (
            <div className="soft-card elec-card">
              <div className="row-between">
                <h3 className="serif">{t(C.roomSpec)} · {activeRoom.name[lang]}</h3>
                {activeRoomResult && (
                  <span className="muted small">
                    {activeRoomResult.specCode} · {fmtArea(activeRoomResult.netAreaM2, units)} · {fmtTileSize(activeRoomSpec.tileW, activeRoomSpec.tileH, units)} · {activeRoomResult.fullCount} / {activeRoomResult.cutCount}
                  </span>
                )}
              </div>

              <div className="elec-form">
                <label>{t(C.preset)}
                  <select
                    value={activeRoomSpec.presetId ?? ""}
                    disabled={locked}
                    onChange={(e) => {
                      const p = findTilingPreset(e.target.value);
                      if (p) patchRoomSpec(activeRoom.id, floorFromPreset(p));
                    }}
                  >
                    <option value="">—</option>
                    {FLOOR_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>{p.name[lang]}</option>
                    ))}
                  </select>
                </label>

                <label>{t(C.material)}
                  <select
                    value={activeRoomSpec.material}
                    disabled={locked}
                    onChange={(e) => patchRoomSpec(activeRoom.id, { material: e.target.value as TilingMaterial, presetId: undefined })}
                  >
                    {TILING_MATERIALS.filter((m) => m !== "wallboard").map((m) => (
                      <option key={m} value={m}>{t(MATERIAL_LABEL[m])}</option>
                    ))}
                  </select>
                </label>

                <label>{t(C.pattern)}
                  <select
                    value={activeRoomSpec.pattern}
                    disabled={locked}
                    onChange={(e) => patchRoomSpec(activeRoom.id, { pattern: e.target.value as TilingPattern })}
                  >
                    {TILING_PATTERNS.map((p) => (
                      <option key={p} value={p}>{t(PATTERN_LABEL[p])}</option>
                    ))}
                  </select>
                </label>

                <label>{t(C.tileW)}
                  <input
                    type="number"
                    min={50}
                    max={3000}
                    step={50}
                    value={activeRoomSpec.tileW}
                    disabled={locked}
                    onChange={(e) => patchRoomSpec(activeRoom.id, { tileW: Math.max(50, Number(e.target.value) || 600), presetId: undefined })}
                  />
                </label>

                <label>{t(C.tileH)}
                  <input
                    type="number"
                    min={50}
                    max={3000}
                    step={50}
                    value={activeRoomSpec.tileH}
                    disabled={locked}
                    onChange={(e) => patchRoomSpec(activeRoom.id, { tileH: Math.max(50, Number(e.target.value) || 600), presetId: undefined })}
                  />
                </label>
              </div>

              <div className="tiling-subrow">
                <span className="small muted">{t(C.baseColor)}</span>
                <div className="tiling-swatches">
                  {SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`tiling-swatch${activeRoomSpec.color.toLowerCase() === hex ? " on" : ""}`}
                      style={{ background: hex }}
                      aria-label={hex}
                      disabled={locked}
                      onClick={() => patchRoomSpec(activeRoom.id, { color: hex })}
                    />
                  ))}
                  <input
                    type="color"
                    aria-label={t(C.baseColor)}
                    value={activeRoomSpec.color}
                    disabled={locked}
                    onChange={(e) => patchRoomSpec(activeRoom.id, { color: e.target.value })}
                  />
                </div>
                <label className="small tiling-check">
                  <input
                    type="checkbox"
                    checked={activeRoomSpec.skirting !== false}
                    disabled={locked}
                    onChange={(e) => patchRoomSpec(activeRoom.id, { skirting: e.target.checked })}
                  />
                  {t(C.skirting)}
                </label>
              </div>

              <CollapsibleAdvanced title={t(C.advTitle)}>
                <div className="elec-form">
                  <label>{t(C.groutMm)}
                    <input
                      type="number"
                      min={0}
                      max={15}
                      step={0.5}
                      value={activeRoomSpec.groutMm}
                      disabled={locked}
                      onChange={(e) => patchRoomSpec(activeRoom.id, { groutMm: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </label>
                  <label>{t(C.wastage)}
                    <input
                      type="number"
                      min={0}
                      max={40}
                      step={1}
                      value={activeRoomSpec.wastagePct ?? 8}
                      disabled={locked}
                      onChange={(e) => patchRoomSpec(activeRoom.id, { wastagePct: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </label>
                  <label>{t(C.groutColor)}
                    <input
                      type="color"
                      value={activeRoomSpec.groutColor}
                      disabled={locked}
                      onChange={(e) => patchRoomSpec(activeRoom.id, { groutColor: e.target.value })}
                    />
                  </label>
                </div>
                <div className="tiling-nudge small" style={{ marginTop: 8, marginLeft: 0 }}>
                  <span className="muted">{t(C.origin)}:</span>
                  <button type="button" className="btn-pill ghost tiny" disabled={locked} onClick={() => patchRoomSpec(activeRoom.id, { originX: Math.round(((activeRoomResult?.origin.x ?? 0) - 0.05) * 1000) / 1000, originZ: activeRoomResult?.origin.z ?? 0 })}>←</button>
                  <button type="button" className="btn-pill ghost tiny" disabled={locked} onClick={() => patchRoomSpec(activeRoom.id, { originX: Math.round(((activeRoomResult?.origin.x ?? 0) + 0.05) * 1000) / 1000, originZ: activeRoomResult?.origin.z ?? 0 })}>→</button>
                  <button type="button" className="btn-pill ghost tiny" disabled={locked} onClick={() => patchRoomSpec(activeRoom.id, { originX: activeRoomResult?.origin.x ?? 0, originZ: Math.round(((activeRoomResult?.origin.z ?? 0) - 0.05) * 1000) / 1000 })}>↑</button>
                  <button type="button" className="btn-pill ghost tiny" disabled={locked} onClick={() => patchRoomSpec(activeRoom.id, { originX: activeRoomResult?.origin.x ?? 0, originZ: Math.round(((activeRoomResult?.origin.z ?? 0) + 0.05) * 1000) / 1000 })}>↓</button>
                </div>
              </CollapsibleAdvanced>
            </div>
          )}

          <div className="soft-card elec-card">
            <h3 className="serif">{t(C.doorJoints)}</h3>
            {interiorDoors.length === 0 ? (
              <p className="muted small">{t(C.noInteriorDoors)}</p>
            ) : (
              <div className="tiling-doors">
                {interiorDoors.map((d) => (
                  <div key={d.doorId} className="tiling-door-row">
                    <span className="small">
                      <b>{roomName(d.roomA)}</b> ↔ <b>{roomName(d.roomB!)}</b>
                    </span>
                    <select
                      aria-label={`${roomName(d.roomA)} - ${roomName(d.roomB!)}`}
                      value={d.joint}
                      disabled={locked}
                      onChange={(e) => {
                        const joint = e.target.value as DoorJoint;
                        updateDraft((cur) => {
                          cur.doors = { ...(cur.doors ?? {}), [d.doorId]: joint };
                          return cur;
                        });
                      }}
                    >
                      {DOOR_JOINTS.map((j) => (
                        <option key={j} value={j}>{t(DOOR_JOINT_LABEL[j])}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {subTab === "wall" && activeRoom && activeWallSpec && (
        <div className="soft-card elec-card">
          <div className="tiling-wall-controls">
            <label className="small">{t(C.roomLabel)}
              <select value={activeRoom.id} onChange={(e) => { setSelectedRoomId(e.target.value); setSelectedWallIdx(0); }}>
                {fp.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name[lang]}{draft.walls?.[r.id]?.enabled ? " ✓" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="small tiling-check">
              <input
                type="checkbox"
                checked={activeWallSpec.enabled}
                disabled={locked}
                onChange={(e) => patchWallSpec(activeRoom.id, { enabled: e.target.checked })}
              />
              {t(C.enableWall)}
            </label>
          </div>

          {!activeWallSpec.enabled ? (
            <p className="muted small">{t(C.noWallEnabled)}</p>
          ) : (
            <>
              <div className="elec-form">
                <label>{t(C.preset)}
                  <select
                    value={activeWallSpec.presetId ?? ""}
                    disabled={locked}
                    onChange={(e) => {
                      const p = findTilingPreset(e.target.value);
                      if (p) patchWallSpec(activeRoom.id, wallFromPreset(p, true));
                    }}
                  >
                    <option value="">—</option>
                    {WALL_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>{p.name[lang]}</option>
                    ))}
                  </select>
                </label>

                <label>{t(C.pattern)}
                  <select
                    value={activeWallSpec.pattern}
                    disabled={locked}
                    onChange={(e) => patchWallSpec(activeRoom.id, { pattern: e.target.value as WallTilingPattern })}
                  >
                    {WALL_TILING_PATTERNS.map((p) => (
                      <option key={p} value={p}>{t(PATTERN_LABEL[p])}</option>
                    ))}
                  </select>
                </label>

                <label>{t(C.tileW)}
                  <input type="number" min={50} max={3000} step={50} value={activeWallSpec.tileW} disabled={locked}
                    onChange={(e) => patchWallSpec(activeRoom.id, { tileW: Math.max(50, Number(e.target.value) || 600), presetId: undefined })} />
                </label>
                <label>{t(C.tileH)}
                  <input type="number" min={50} max={3000} step={50} value={activeWallSpec.tileH} disabled={locked}
                    onChange={(e) => patchWallSpec(activeRoom.id, { tileH: Math.max(50, Number(e.target.value) || 300), presetId: undefined })} />
                </label>
                <label>{t(C.wallHeight)}
                  <div className="row-gap">
                    <input type="number" min={0} max={3} step={0.1} value={activeWallSpec.bottomM ?? 0} disabled={locked}
                      onChange={(e) => patchWallSpec(activeRoom.id, { bottomM: Math.max(0, Number(e.target.value) || 0) })} />
                    <input type="number" min={0.5} max={4} step={0.1} value={activeWallSpec.topM ?? elecPlan.settings.ceilingH} disabled={locked}
                      onChange={(e) => patchWallSpec(activeRoom.id, { topM: Math.max(0.5, Number(e.target.value) || 2.6) })} />
                  </div>
                </label>
                {wallRoomFaces.length > 0 && (
                  <label>{t(C.wallLabel)}
                    <select value={activeWallFace?.wallIndex ?? 0} onChange={(e) => setSelectedWallIdx(Number(e.target.value))}>
                      {wallRoomFaces.map((wf, idx) => (
                        <option key={wf.wallIndex} value={wf.wallIndex}>
                          #{idx + 1} · {fmtRoomLen(wf.lenM, units)} ({fmtArea(wf.netAreaM2, units)} · {wf.drillHoles.length} {t(C.drillHoles)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {activeWallFace && (() => {
                const padX = 0.35;
                const padY = 0.25;
                const vbW = activeWallFace.lenM + padX * 2;
                const vbH = activeWallFace.ceilingH + padY * 2;
                const yOf = (h: number) => padY + (activeWallFace.ceilingH - h);
                return (
                  <div className="tiling-wall-preview">
                    <svg className="plan-svg" viewBox={`0 0 ${vbW} ${vbH}`} role="img" aria-label={t(C.wallLabel)}>
                      {/* Base wall rectangle */}
                      <rect x={padX} y={padY} width={activeWallFace.lenM} height={activeWallFace.ceilingH} fill="#F8FAFC" stroke="#0F172A" strokeWidth={0.025} />
                      {/* Clipped wall tiles */}
                      {activeWallFace.tiles.map((trc, idx) => (
                        <rect
                          key={idx}
                          x={padX + trc.x0}
                          y={yOf(trc.y1)}
                          width={trc.x1 - trc.x0}
                          height={trc.y1 - trc.y0}
                          fill={activeWallFace.spec.color}
                          fillOpacity={trc.kind === "cut" ? 0.78 : 0.95}
                          stroke={activeWallFace.spec.groutColor}
                          strokeWidth={0.012}
                        />
                      ))}
                      {/* Openings (doors / windows) */}
                      {activeWallFace.openings.map((o, i) => (
                        <g key={i}>
                          <rect
                            x={padX + o.s0}
                            y={yOf(o.top)}
                            width={o.s1 - o.s0}
                            height={o.top - o.bottom}
                            fill={o.kind === "window" ? "#dbeafe" : "#e7e0d4"}
                            stroke="#5e594f"
                            strokeWidth={0.018}
                            strokeDasharray={o.kind === "window" ? "0.06 0.04" : undefined}
                          />
                        </g>
                      ))}
                      {/* MEP drill-hole targets (水钻打孔) */}
                      {activeWallFace.drillHoles.map((dh) => {
                        const cx = padX + dh.s;
                        const cy = yOf(dh.h);
                        const col = dh.kind === "electric" ? "#dc2626" : "#0284c7";
                        return (
                          <g key={dh.id}>
                            <circle cx={cx} cy={cy} r={0.065} fill="#fff" stroke={col} strokeWidth={0.022} />
                            <line x1={cx - 0.04} y1={cy} x2={cx + 0.04} y2={cy} stroke={col} strokeWidth={0.016} />
                            <line x1={cx} y1={cy - 0.04} x2={cx} y2={cy + 0.04} stroke={col} strokeWidth={0.016} />
                            <title>{`${dh.label[lang]} · s=${fmtRoomLen(dh.s, units)} · h=${fmtRoomLen(dh.h, units)}`}</title>
                          </g>
                        );
                      })}
                      <text x={padX + activeWallFace.lenM / 2} y={vbH - 0.06} textAnchor="middle" fontSize={0.11} fill="#5e594f">
                        {fmtRoomLen(activeWallFace.lenM, units)} · {activeWallFace.specCode} · {activeWallFace.fullCount} / {activeWallFace.cutCount}
                      </text>
                      <text x={0.16} y={padY + activeWallFace.ceilingH / 2} textAnchor="middle" fontSize={0.11} fill="#5e594f" transform={`rotate(-90 0.16 ${padY + activeWallFace.ceilingH / 2})`}>
                        {fmtRoomLen(activeWallFace.ceilingH, units)}
                      </text>
                    </svg>

                    <div className="small">
                      <b>{t(C.drillHoles)}: {activeWallFace.drillHoles.length}</b>
                      {activeWallFace.drillHoles.length === 0 ? (
                        <p className="muted tiny">{t(C.noDrills)}</p>
                      ) : (
                        <ul className="elec-totals tiny">
                          {activeWallFace.drillHoles.map((dh) => (
                            <li key={dh.id}>
                              <b>{dh.label[lang]}</b> ({dh.kind === "electric" ? "⚡" : "💧"}) · s = {fmtRoomLen(dh.s, units)} · h = {fmtRoomLen(dh.h, units)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </div>
      )}

      {subTab === "bom" && (
        <>
          <div className="tiling-kpis">
            <div className="soft-card tiling-kpi">
              <small className="muted">{t(C.kpiBuyArea)}</small>
              <b>{fmtArea(plan.bom.totalBuyAreaM2, units)}</b>
              <span className="tiny muted">{fmtArea(plan.bom.totalFloorAreaM2, units)} + {fmtArea(plan.bom.totalWallAreaM2, units)}</span>
            </div>
            <div className="soft-card tiling-kpi">
              <small className="muted">{t(C.kpiTilesBoxes)}</small>
              <b>{plan.bom.totalBuyTiles} / {plan.bom.totalBoxes}</b>
              <span className="tiny muted">{plan.bom.totalFullTiles} full · {plan.bom.totalCutTiles} cut</span>
            </div>
            <div className="soft-card tiling-kpi">
              <small className="muted">{t(C.kpiSaved)}</small>
              <b>{plan.bom.totalOffcutSaved} pcs</b>
              <span className="tiny muted">kerf {draft.kerfMm ?? 3} mm</span>
            </div>
            <div className="soft-card tiling-kpi">
              <small className="muted">{t(C.kpiGroutAdh)}</small>
              <b>{plan.bom.totalGroutTubes} / {plan.bom.totalAdhesiveBags}</b>
              <span className="tiny muted">{plan.bom.totalGroutLengthM} m · {fmtArea(plan.bom.totalAdhesiveAreaM2, units)}</span>
            </div>
            <div className="soft-card tiling-kpi">
              <small className="muted">{t(C.kpiTrimDrill)}</small>
              <b>{fmtRoomLen(plan.bom.skirtingLengthM, units)} · {plan.bom.thresholdCount + plan.bom.stripCount} · {plan.bom.drillHoleCount}</b>
              <span className="tiny muted">{plan.bom.skirtingPieces} pcs · {plan.bom.thresholdCount}T / {plan.bom.stripCount}S</span>
            </div>
            <div className="soft-card tiling-kpi">
              <small className="muted">{t(C.kpiFreight)}</small>
              <b>{plan.bom.totalWeightKg.toLocaleString("en")} kg</b>
              <span className="tiny muted">{fmtVolume(plan.bom.totalCbm, units)}</span>
            </div>
          </div>

          <div className="soft-card elec-card">
            <div className="elec-table-wrap">
              <table className="elec-table">
                <thead>
                  <tr>
                    <th>{t(C.colCode)}</th>
                    <th>{t(C.colSpec)}</th>
                    <th className="num">{t(C.colNet)}</th>
                    <th className="num">{t(C.colFullCut)}</th>
                    <th className="num">{t(C.colSaved)}</th>
                    <th className="num">{t(C.colBuy)}</th>
                    <th className="num">{t(C.colBoxes)}</th>
                    <th className="num">{t(C.colGrout)}</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.bom.lines.map((line) => (
                    <tr key={line.specCode}>
                      <td><span className="chip plain">{line.specCode}</span></td>
                      <td>
                        <div><b>{line.label[lang]}</b></div>
                        <div className="tiny muted">
                          {fmtTileSize(line.tileW, line.tileH, units)} · {line.roomIds.map(roomName).join(", ")}
                        </div>
                      </td>
                      <td className="num">{fmtArea(line.netAreaM2, units)}</td>
                      <td className="num">{line.fullCount} / {line.cutCount}</td>
                      <td className="num">{line.offcutSaved > 0 ? `−${line.offcutSaved}` : "0"}</td>
                      <td className="num"><b>{line.buyCount}</b> <small className="muted">(+{line.wastagePct}%)</small></td>
                      <td className="num">{line.boxes}</td>
                      <td className="num">{line.groutTubes > 0 ? `${line.groutTubes}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <details className="tiling-explain">
              <summary className="small">{t(C.howCalc)}</summary>
              <ul className="elec-totals tiny">
                {plan.bom.explain.map((e, i) => <li key={`sum-${i}`}>{e[lang]}</li>)}
                {plan.bom.lines.map((l) => <li key={l.specCode}>{l.explain[lang]}</li>)}
              </ul>
            </details>
            <p className="muted tiny">{t(C.caution)}</p>
          </div>
        </>
      )}
    </section>
  );
}
