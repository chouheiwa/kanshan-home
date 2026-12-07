"use client";

// Item #168 (Kujiale Tier 1): Interactive 2D Free Wall Drag / Resize & Non-Load-Bearing Room Merge/Split Editor
// Full live recalculation of room areas, tiling, paint, MEP & total budget, synced straight to 3D Scene + PATCH API.
import { useEffect, useMemo, useRef, useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import { roomInterior } from "@/lib/home/geometry";
import { STRUCTURAL_LEGEND_COPY } from "@/lib/home/structuralGuard";
import {
  computeWallEditImpact,
  extractEditableWalls,
  getRoomDimensions,
  mergeRoomsAcrossWall,
  moveEditableWall,
  setRoomDimensionMm,
  splitRoomWithWall,
  type EditableWall,
} from "@/lib/home/wallEdit";
import type { Floorplan, Lang, RoomKind, WallClue } from "@/lib/home/types";

const COPY = {
  title: tr("Free Wall Resize & Room Merge/Split", "自由拖墙改尺寸 & 拆改打通编辑器", "自由拖牆改尺寸 & 拆改打通編輯器", "自由間取り壁移動・統合・分割エディタ"),
  sub: tr(
    "Drag any wall or click a millimeter dimension to resize; click an interior non-load-bearing wall to merge rooms or split a large space. Applies directly to 3D, tiling, paint, MEP & budget.",
    "在 2D 画布直接拖拽墙体或点击毫米尺寸键入精确数值，相邻共享墙自动严丝合缝；点击非承重共享墙可一键打通合并，或拆分大空间隔出书房/儿童角，应用后 3D/铺砖/乳胶漆/水电/预算全链路自动重算！",
    "在 2D 畫布直接拖曳牆體或點擊毫米尺寸鍵入精確數值，相鄰共享牆自動嚴絲合縫；點擊非承重共享牆可一鍵打通合併，或拆分大空間隔出書房/兒童角，套用後 3D/鋪磚/乳膠漆/水電/預算全鏈路自動重算！",
    "壁をドラッグまたはmm入力で寸法変更。非耐力壁の撤去統合や間仕切り分割が3D・面積・積算に即時反映されます。",
  ),
  apply: tr("Apply to 3D Floorplan", "应用到 3D 户型", "套用到 3D 戶型", "3D間取りに適用"),
  applying: tr("Applying…", "正在同步重算…", "正在同步重算…", "適用中…"),
  undo: tr("Undo Edit", "撤回上一步", "撤回上一步", "1つ戻す"),
  reset: tr("Reset Draft", "还原初始户型", "還原初始戶型", "初期状態に戻す"),
  mergeBtn: tr("Knock Down & Merge Rooms", "打通合并房间", "打通合併房間", "壁を撤去して部屋を統合"),
  splitTitle: tr("Split Room with New Partition", "新增隔墙拆分房间", "新增隔牆拆分房間", "新設壁で部屋を分割"),
  splitBtn: tr("Split Space", "新增隔墙一分为二", "新增隔牆一分為二", "スペースを分割"),
  loadBearingLocked: tr("Load-Bearing Safety Lock", "承重墙红锁保护 · 严禁拆改", "承重牆紅鎖保護 · 嚴禁拆改", "耐力壁ロック・解体禁止"),
  dragHint: tr("Drag blue/slate walls directly, or click any mm label to edit", "拖拽墙体推拉尺寸 · 点击绿色/蓝色尺寸标签键入精确毫米", "拖曳牆體推拉尺寸 · 點擊尺寸標籤鍵入精確毫米", "壁をドラッグ、またはmm数値クリックで編集"),
  demoNote: tr(
    "Demo preview mode: changes update 3D, areas, tiling & budget locally in real time (not persisted to public demo).",
    "公开示范屋本地预览模式：点击「应用到 3D 户型」将实时联动更新 3D 墙体、净面积、铺砖与预算（不改动公共示范屋库）。",
    "公開示範屋本地預覽模式：點擊「套用到 3D 戶型」將即時聯動更新 3D 牆體、淨面積、鋪磚與預算（不改動公共示範屋庫）。",
    "デモローカルプレビュー：3D・面積・積算に即時反映されます（DBには保存されません）。",
  ),
};

const SPLIT_ROOM_KIND_OPTIONS: Array<{ kind: RoomKind; label: ReturnType<typeof tr> }> = [
  { kind: "study", label: tr("Study", "书房", "書房", "書斎") },
  { kind: "bedroom", label: tr("Kids Play / Bedroom", "儿童游乐角 / 卧室", "兒童遊樂角 / 睡房", "キッズ・寝室") },
  { kind: "dining", label: tr("Dining Zone", "独立餐厅", "獨立餐廳", "ダイニング") },
  { kind: "other", label: tr("Storage / Utility", "储物/多功能间", "儲物/多功能間", "収納・多目的室") },
];

type Props = {
  fp: Floorplan & { wallClues?: WallClue[] };
  lang: Lang;
  ceilingH?: number;
  market?: string;
  shelterRoomId?: string;
  readOnly?: boolean;
  onApply: (nextFp: Floorplan) => Promise<boolean> | boolean;
  onClose?: () => void;
};

export function WallEditCanvas({ fp, lang, ceilingH = 2.6, market, shelterRoomId, readOnly, onApply, onClose }: Props) {
  const [draftFp, setDraftFp] = useState<Floorplan & { wallClues?: WallClue[] }>(fp);
  const [history, setHistory] = useState<Array<Floorplan & { wallClues?: WallClue[] }>>([]);
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [editingDim, setEditingDim] = useState<{ roomId: string; axis: "x" | "z"; valueMm: string } | null>(null);
  const [splitRoomId, setSplitRoomId] = useState<string>(
    () => fp.rooms.find((r) => r.kind === "living")?.id ?? fp.rooms[0]?.id ?? "",
  );
  const [splitAxis, setSplitAxis] = useState<"x" | "z">("x");
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [splitKind, setSplitKind] = useState<RoomKind>("study");
  const [feedback, setFeedback] = useState<{ text: string; tone: "ok" | "warn" | "blocked" } | null>(null);
  const [busy, setBusy] = useState(false);

  // Live SVG drag state
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{
    wall: EditableWall;
    startClientX: number;
    startClientY: number;
    baseFp: Floorplan & { wallClues?: WallClue[] };
    lastDeltaM: number;
  } | null>(null);
  const [dragLabel, setDragLabel] = useState<string | null>(null);

  // Reset draft only if external fp.id or room count changes cleanly from outside
  const fpSig = `${fp.id}:${fp.rooms.length}:${fp.bounds.minX.toFixed(2)}:${fp.bounds.maxX.toFixed(2)}`;
  useEffect(() => {
    setDraftFp(fp);
    setHistory([]);
    setSelectedWallId(null);
    setEditingDim(null);
    setFeedback(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fpSig]);

  const [hoveredWallId, setHoveredWallId] = useState<string | null>(null);
  const walls = useMemo(
    () => extractEditableWalls(draftFp, { shelterRoomId, market: market ?? draftFp.market }),
    [draftFp, shelterRoomId, market],
  );
  const dims = useMemo(() => getRoomDimensions(draftFp), [draftFp]);
  const impact = useMemo(() => computeWallEditImpact(fp, draftFp, ceilingH), [fp, draftFp, ceilingH]);
  const selectedWall = walls.find((w) => w.id === selectedWallId) ?? null;
  const hasChanges = history.length > 0 || impact.deltaAreaM2 !== 0 || impact.beforeRoomCount !== impact.afterRoomCount;

  const commitDraft = (next: Floorplan, msg: string) => {
    setHistory((prev) => [...prev.slice(-14), draftFp]);
    setDraftFp({ ...next, wallClues: next.wallClues ?? draftFp.wallClues });
    setFeedback({ text: msg, tone: "ok" });
  };

  const handleStepWall = (wall: EditableWall, deltaMm: number) => {
    const res = moveEditableWall(draftFp, wall.id, deltaMm / 1000, {
      shelterRoomId,
      market: market ?? draftFp.market,
    });
    if (!res.ok || !res.floorplan) {
      setFeedback({
        text: res.errorI18n?.[lang] ?? res.error ?? "Cannot move wall.",
        tone: res.blocked ? "blocked" : "warn",
      });
      return;
    }
    const sign = deltaMm > 0 ? "+" : "";
    commitDraft(
      res.floorplan,
      lang === "en"
        ? `Wall shifted ${sign}${deltaMm}mm (${wall.label.en})`
        : `已推拉墙体 ${sign}${deltaMm}mm（${wall.label[lang]}）`,
    );
  };

  const handleMergeWall = (wall: EditableWall) => {
    const res = mergeRoomsAcrossWall(draftFp, wall.id, {
      shelterRoomId,
      market: market ?? draftFp.market,
    });
    if (!res.ok || !res.floorplan) {
      setFeedback({
        text: res.errorI18n?.[lang] ?? res.error ?? "Blocked.",
        tone: res.blocked ? "blocked" : "warn",
      });
      return;
    }
    setSelectedWallId(null);
    commitDraft(
      res.floorplan,
      lang === "en"
        ? `Knocked down shared wall & merged ${wall.label.en}!`
        : `已打通非承重墙，合并「${wall.label[lang]}」为连通大空间！`,
    );
  };

  const handleCommitDimEdit = () => {
    if (!editingDim) return;
    const targetMm = Number(editingDim.valueMm);
    const roomBefore = dims.find((d) => d.roomId === editingDim.roomId);
    const prevMm = editingDim.axis === "x" ? roomBefore?.widthMm : roomBefore?.depthMm;
    const res = setRoomDimensionMm(draftFp, editingDim.roomId, editingDim.axis, targetMm);
    if (!res.ok || !res.floorplan) {
      setFeedback({ text: res.errorI18n?.[lang] ?? res.error ?? "Invalid dimension.", tone: "warn" });
      return;
    }
    setEditingDim(null);
    commitDraft(
      res.floorplan,
      lang === "en"
        ? `${roomBefore?.name.en ?? "Room"} resized ${prevMm ?? 0}mm → ${Math.round(targetMm)}mm`
        : `${roomBefore?.name[lang] ?? "房间"} 尺寸已更新：${(prevMm ?? 0).toLocaleString()} mm → ${Math.round(targetMm).toLocaleString()} mm`,
    );
  };

  const handleSplitRoom = () => {
    const targetDim = dims.find((d) => d.roomId === splitRoomId) ?? dims[0];
    if (!targetDim) return;
    const coord =
      splitAxis === "x"
        ? targetDim.minX + targetDim.widthM * splitRatio
        : targetDim.minZ + targetDim.depthM * splitRatio;
    const res = splitRoomWithWall(draftFp, targetDim.roomId, splitAxis, coord, { newKind: splitKind });
    if (!res.ok || !res.floorplan) {
      setFeedback({ text: res.errorI18n?.[lang] ?? res.error ?? "Cannot split room.", tone: "warn" });
      return;
    }
    commitDraft(
      res.floorplan,
      lang === "en"
        ? `Added partition wall inside ${targetDim.name.en} (now ${res.floorplan.rooms.length} rooms).`
        : `已在「${targetDim.name[lang]}」新增隔墙拆分出独立空间（共 ${res.floorplan.rooms.length} 间房）！`,
    );
  };

  const handleUndo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setDraftFp(prev);
    setSelectedWallId(null);
    setFeedback({ text: lang === "en" ? "Reverted last wall edit." : "已撤回上一步改墙操作。", tone: "ok" });
  };

  const handleReset = () => {
    setDraftFp(fp);
    setHistory([]);
    setSelectedWallId(null);
    setEditingDim(null);
    setFeedback({ text: lang === "en" ? "Draft reset to original floorplan." : "已还原初始户型。", tone: "ok" });
  };

  const handleApplyTo3D = async () => {
    setBusy(true);
    try {
      const ok = await onApply(draftFp);
      if (ok) {
        setFeedback({
          text: readOnly
            ? lang === "en"
              ? "Applied locally to 3D view, areas, tiling & budget!"
              : "已实时应用到 3D 视口，净面积、铺砖、乳胶漆与预算已全部联动重算！"
            : lang === "en"
              ? "Saved to design & recalculated 3D, tiling, paint, MEP & budget!"
              : "已保存至方案并同步重算 3D 墙体、净面积、铺砖、乳胶漆、水电与全屋总预算！",
          tone: "ok",
        });
      }
    } finally {
      setBusy(false);
    }
  };

  // SVG viewport bounds
  const pad = 1.15;
  const minX = draftFp.bounds.minX - pad;
  const minZ = draftFp.bounds.minZ - pad;
  const vbW = Math.max(5, draftFp.bounds.maxX - draftFp.bounds.minX + pad * 2);
  const vbH = Math.max(5, draftFp.bounds.maxZ - draftFp.bounds.minZ + pad * 2);

  // SVG pointer drag handlers for free wall push/pull
  const handleWallPointerDown = (e: React.PointerEvent, wall: EditableWall) => {
    e.stopPropagation();
    setSelectedWallId(wall.id);
    if (wall.isLoadBearing) {
      setFeedback({
        text:
          wall.legalWarning?.[lang] ??
          wall.loadBearingReason?.[lang] ??
          COPY.loadBearingLocked[lang],
        tone: "blocked",
      });
      return;
    }
    if (!wall.moveAxis) return;
    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {}
    dragRef.current = {
      wall,
      startClientX: e.clientX,
      startClientY: e.clientY,
      baseFp: draftFp,
      lastDeltaM: 0,
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const svg = svgRef.current;
    if (!drag || !svg || !drag.wall.moveAxis) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const scaleX = vbW / rect.width;
    const scaleZ = vbH / rect.height;
    const rawDeltaM =
      drag.wall.moveAxis === "x"
        ? (e.clientX - drag.startClientX) * scaleX
        : (e.clientY - drag.startClientY) * scaleZ;
    // Snap to crisp 50mm (0.05m) architectural grid increments
    const snappedM = Math.round(rawDeltaM / 0.05) * 0.05;
    if (Math.abs(snappedM - drag.lastDeltaM) < 0.01) return;
    const res = moveEditableWall(drag.baseFp, drag.wall.id, snappedM, {
      shelterRoomId,
      market: market ?? drag.baseFp.market,
    });
    if (res.ok && res.floorplan) {
      drag.lastDeltaM = snappedM;
      setDraftFp({ ...res.floorplan, wallClues: res.floorplan.wallClues ?? drag.baseFp.wallClues });
      const deltaMm = Math.round(snappedM * 1000);
      const sign = deltaMm > 0 ? "+" : "";
      setDragLabel(`${drag.wall.label[lang]} ${sign}${deltaMm} mm`);
    }
  };

  const handleSvgPointerUp = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragLabel(null);
    if (Math.abs(drag.lastDeltaM) >= 0.01) {
      setHistory((prev) => [...prev.slice(-14), drag.baseFp]);
      const mm = Math.round(drag.lastDeltaM * 1000);
      setFeedback({
        text:
          lang === "en"
            ? `Dragged ${drag.wall.label.en} by ${mm > 0 ? "+" : ""}${mm}mm`
            : `已自由拖墙 ${drag.wall.label[lang]} ${mm > 0 ? "+" : ""}${mm} mm，相邻房间已自动联动！`,
        tone: "ok",
      });
    }
  };

  // Preview split line coordinates for selected room
  const splitTargetDim = dims.find((d) => d.roomId === splitRoomId) ?? dims[0];
  const splitLine = splitTargetDim
    ? splitAxis === "x"
      ? {
          x1: splitTargetDim.minX + splitTargetDim.widthM * splitRatio,
          z1: splitTargetDim.minZ,
          x2: splitTargetDim.minX + splitTargetDim.widthM * splitRatio,
          z2: splitTargetDim.maxZ,
        }
      : {
          x1: splitTargetDim.minX,
          z1: splitTargetDim.minZ + splitTargetDim.depthM * splitRatio,
          x2: splitTargetDim.maxX,
          z2: splitTargetDim.minZ + splitTargetDim.depthM * splitRatio,
        }
    : null;

  return (
    <div className="kj-wall-editor" data-testid="wall-edit-canvas">
      <div className="kj-wall-editor-head">
        <div>
          <h3>{COPY.title[lang]}</h3>
          <p className="muted small">{COPY.sub[lang]}</p>
        </div>
        {onClose && (
          <button type="button" className="btn-pill ghost small" data-testid="wall-edit-close-btn" onClick={onClose}>
            ✕
          </button>
        )}
      </div>

      {readOnly && <div className="kj-wall-demo-banner">{COPY.demoNote[lang]}</div>}

      {/* Impact Summary Strip (Area / Paint / Tiling / Budget Delta) */}
      <div className="kj-wall-impact-strip" data-testid="wall-edit-impact">
        <div className="kj-impact-cell">
          <span>{lang === "en" ? "Total Net Area" : "套内净面积"}</span>
          <strong>
            {impact.afterTotalAreaM2}㎡
            {impact.deltaAreaM2 !== 0 && (
              <em className={impact.deltaAreaM2 > 0 ? "pos" : "neg"}>
                {" "}
                ({impact.deltaAreaM2 > 0 ? "+" : ""}
                {impact.deltaAreaM2}㎡)
              </em>
            )}
          </strong>
        </div>
        <div className="kj-impact-cell">
          <span>{lang === "en" ? "Rooms" : "房间数"}</span>
          <strong>
            {impact.afterRoomCount}
            {impact.afterRoomCount !== impact.beforeRoomCount && (
              <em className="pos"> (原 {impact.beforeRoomCount})</em>
            )}
          </strong>
        </div>
        <div className="kj-impact-cell">
          <span>{lang === "en" ? "Tiling Est." : "铺砖算量"}</span>
          <strong>
            {impact.afterTilingBoxes} {lang === "en" ? "box" : "箱"}
            {impact.deltaTilingBoxes !== 0 && (
              <em className={impact.deltaTilingBoxes > 0 ? "pos" : "neg"}>
                {" "}
                ({impact.deltaTilingBoxes > 0 ? "+" : ""}
                {impact.deltaTilingBoxes})
              </em>
            )}
          </strong>
        </div>
        <div className="kj-impact-cell">
          <span>{lang === "en" ? "Paint Area" : "乳胶漆面积"}</span>
          <strong>
            {impact.afterWallPaintAreaM2}㎡
            {impact.deltaWallPaintAreaM2 !== 0 && (
              <em className={impact.deltaWallPaintAreaM2 > 0 ? "pos" : "neg"}>
                {" "}
                ({impact.deltaWallPaintAreaM2 > 0 ? "+" : ""}
                {impact.deltaWallPaintAreaM2}㎡)
              </em>
            )}
          </strong>
        </div>
      </div>

      {/* Interactive 2D Architectural SVG Canvas */}
      <div className="kj-wall-svg-wrap">
        <div className="kj-wall-svg-hint">
          <span>{dragLabel ? `↔ ${dragLabel}` : COPY.dragHint[lang]}</span>
          <span className="kj-wall-legend" data-testid="walledit-structural-legend">
            <i>
              <b className="kj-wall-swatch-solid" /> {STRUCTURAL_LEGEND_COPY.loadBearing[lang]}
            </i>
            <i>
              <b className="kj-wall-swatch-hollow" /> {STRUCTURAL_LEGEND_COPY.partition[lang]}
            </i>
          </span>
        </div>

        <svg
          ref={svgRef}
          className="kj-wall-svg"
          viewBox={`${minX} ${minZ} ${vbW} ${vbH}`}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
        >
          {/* Subtle architectural blueprint grid */}
          <defs>
            <pattern id="kj-wall-grid" width="1" height="1" patternUnits="userSpaceOnUse">
              <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#E2E8F0" strokeWidth="0.025" />
            </pattern>
          </defs>
          <rect x={minX} y={minZ} width={vbW} height={vbH} fill="url(#kj-wall-grid)" />

          {/* Room Polygons + Clickable Millimeter Dimension Labels */}
          {draftFp.rooms.map((room) => {
            const pts = room.polygon.map((p) => `${p.x},${p.z}`).join(" ");
            const ctr = roomInterior(room.polygon);
            const dim = dims.find((d) => d.roomId === room.id);
            return (
              <g key={room.id}>
                <polygon
                  points={pts}
                  fill={room.id === splitRoomId ? "#EFF6FF" : "#FFFFFF"}
                  stroke="#94A3B8"
                  strokeWidth={0.05}
                />
                <text
                  x={ctr.x}
                  y={ctr.z - 0.16}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={0.3}
                  fontWeight={700}
                  fill="#0F172A"
                >
                  {room.name[lang]}
                </text>
                <text
                  x={ctr.x}
                  y={ctr.z + 0.18}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={0.24}
                  fontWeight={600}
                  fill="#0066FF"
                >
                  {room.area} ㎡
                </text>
                {dim && (
                  <>
                    {/* Clickable Width mm badge */}
                    <g
                      className="kj-svg-dim-pill"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingDim({ roomId: room.id, axis: "x", valueMm: String(dim.widthMm) });
                      }}
                    >
                      <rect
                        x={(dim.minX + dim.maxX) / 2 - 0.56}
                        y={dim.minZ + 0.12}
                        width={1.12}
                        height={0.34}
                        rx={0.14}
                        fill="#EFF6FF"
                        stroke="#3B82F6"
                        strokeWidth={0.035}
                      />
                      <text
                        x={(dim.minX + dim.maxX) / 2}
                        y={dim.minZ + 0.3}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize={0.21}
                        fontWeight={700}
                        fill="#1D4ED8"
                      >
                        ↔ {dim.widthMm}mm
                      </text>
                    </g>
                    {/* Clickable Depth mm badge */}
                    <g
                      className="kj-svg-dim-pill"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingDim({ roomId: room.id, axis: "z", valueMm: String(dim.depthMm) });
                      }}
                    >
                      <rect
                        x={dim.minX + 0.1}
                        y={(dim.minZ + dim.maxZ) / 2 - 0.17}
                        width={1.06}
                        height={0.34}
                        rx={0.14}
                        fill="#F0FDF4"
                        stroke="#16A34A"
                        strokeWidth={0.035}
                      />
                      <text
                        x={dim.minX + 0.63}
                        y={(dim.minZ + dim.maxZ) / 2}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize={0.2}
                        fontWeight={700}
                        fill="#15803D"
                      >
                        ↕ {dim.depthMm}mm
                      </text>
                    </g>
                  </>
                )}
              </g>
            );
          })}

          {/* Preview dashed split line */}
          {splitLine && (
            <line
              x1={splitLine.x1}
              y1={splitLine.z1}
              x2={splitLine.x2}
              y2={splitLine.z2}
              stroke="#8B5CF6"
              strokeWidth={0.07}
              strokeDasharray="0.18 0.1"
              opacity={0.75}
            />
          )}

          {/* Interactive Walls (Sales-Office Standard: Solid Thick Charcoal = Load-Bearing, Hollow White Double-Line = Partition) */}
          {walls.map((w) => {
            const isSelected = w.id === selectedWallId;
            const isHovered = w.id === hoveredWallId;
            const isSpecialBearing = w.structuralKind === "shelter" || w.structuralKind === "counterweight";
            const cursor = w.isLoadBearing
              ? "not-allowed"
              : w.moveAxis === "x"
                ? "ew-resize"
                : w.moveAxis === "z"
                  ? "ns-resize"
                  : "pointer";
            return (
              <g
                key={w.id}
                data-testid={`editable-wall-${w.id}`}
                data-wall-load-bearing={w.isLoadBearing ? "true" : "false"}
                data-wall-kind={w.structuralKind}
                style={{ cursor }}
                onPointerEnter={() => setHoveredWallId(w.id)}
                onPointerLeave={() => setHoveredWallId((cur) => (cur === w.id ? null : cur))}
                onPointerDown={(e) => handleWallPointerDown(e, w)}
              >
                {/* Wide invisible hit target for easy dragging/clicking */}
                <line
                  x1={w.a.x}
                  y1={w.a.z}
                  x2={w.b.x}
                  y2={w.b.z}
                  stroke="transparent"
                  strokeWidth={0.44}
                />
                {w.isLoadBearing ? (
                  <>
                    {/* Solid thick charcoal-black load-bearing / shear / exterior / shelter wall */}
                    {(isSelected || isSpecialBearing) && (
                      <line
                        x1={w.a.x}
                        y1={w.a.z}
                        x2={w.b.x}
                        y2={w.b.z}
                        stroke="#DC2626"
                        strokeWidth={isSelected ? 0.29 : 0.25}
                        strokeLinecap="square"
                      />
                    )}
                    <line
                      x1={w.a.x}
                      y1={w.a.z}
                      x2={w.b.x}
                      y2={w.b.z}
                      stroke={isSelected ? "#7F1D1D" : "#0F172A"}
                      strokeWidth={isSelected ? 0.22 : 0.2}
                      strokeLinecap="square"
                    />
                  </>
                ) : (
                  <>
                    {/* Hollow double-line non-load-bearing partition wall (dark twin borders + white inner core) */}
                    <line
                      x1={w.a.x}
                      y1={w.a.z}
                      x2={w.b.x}
                      y2={w.b.z}
                      stroke={isSelected || isHovered ? "#2563EB" : "#334155"}
                      strokeWidth={isSelected || isHovered ? 0.18 : 0.14}
                      strokeLinecap="butt"
                    />
                    <line
                      x1={w.a.x}
                      y1={w.a.z}
                      x2={w.b.x}
                      y2={w.b.z}
                      stroke={isSelected || isHovered ? "#DBEAFE" : "#FFFFFF"}
                      strokeWidth={isSelected || isHovered ? 0.09 : 0.075}
                      strokeLinecap="butt"
                    />
                  </>
                )}
                {w.isLoadBearing && !w.isExterior && (
                  <text
                    x={w.mid.x}
                    y={w.mid.z - 0.18}
                    textAnchor="middle"
                    fontSize={0.26}
                    fill="#B91C1C"
                  >
                    {w.structuralKind === "shelter" ? "🛡️" : "🔒"}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Direct Exact Millimeter Dimension Input Popover */}
      {editingDim && (
        <div className="kj-dim-input-bar" data-testid="wall-dim-input-bar">
          <span>
            {dims.find((d) => d.roomId === editingDim.roomId)?.name[lang]} ·{" "}
            {editingDim.axis === "x"
              ? lang === "en"
                ? "Width (mm)"
                : "开间宽度 (mm)"
              : lang === "en"
                ? "Depth (mm)"
                : "进深长度 (mm)"}
          </span>
          <input
            type="number"
            min={1000}
            max={18000}
            step={50}
            data-testid="wall-dim-mm-input"
            value={editingDim.valueMm}
            onChange={(e) => setEditingDim({ ...editingDim, valueMm: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCommitDimEdit();
              if (e.key === "Escape") setEditingDim(null);
            }}
          />
          <button
            type="button"
            className="btn-pill primary small"
            data-testid="wall-dim-apply-btn"
            onClick={handleCommitDimEdit}
          >
            {lang === "en" ? "Set mm" : "确认尺寸"}
          </button>
          <button type="button" className="btn-pill ghost small" onClick={() => setEditingDim(null)}>
            ✕
          </button>
        </div>
      )}

      {/* Selected Wall Controls (Push/Pull by mm + Knock Down & Merge / Load-Bearing Red Lock) */}
      {selectedWall && (
        <div className="kj-selected-wall-card" data-testid="selected-wall-controls">
          <div className="kj-selected-wall-head">
            <strong>{selectedWall.label[lang]}</strong>
            <span className={`kj-wall-badge ${selectedWall.isLoadBearing ? "is-locked" : "is-open"}`}>
              {selectedWall.isLoadBearing ? `🔒 ${COPY.loadBearingLocked[lang]}` : `${selectedWall.lengthMm} mm`}
            </span>
          </div>

          {selectedWall.moveAxis && (
            <div className="kj-wall-step-row">
              {[-300, -100, 100, 300].map((mm) => (
                <button
                  key={mm}
                  type="button"
                  className="btn-pill ghost small"
                  data-testid={`wall-step-${mm}`}
                  onClick={() => handleStepWall(selectedWall, mm)}
                >
                  {mm > 0 ? `+${mm}` : mm} mm
                </button>
              ))}
            </div>
          )}

          {selectedWall.roomIds.length === 2 && (
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                className={`btn-pill small ${selectedWall.isLoadBearing ? "ghost" : "primary"}`}
                data-testid="wall-merge-rooms-btn"
                onClick={() => handleMergeWall(selectedWall)}
              >
                {selectedWall.isLoadBearing ? "🔒 " : "🔨 "}
                {COPY.mergeBtn[lang]}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Quick Shared-Wall Merge Shortcuts (e.g. Open Kitchen / Living + Balcony) */}
      {walls.some((w) => w.canMerge) && (
        <div className="kj-quick-merge-box">
          <span className="muted tiny">
            {lang === "en" ? "Quick Merge Non-Load-Bearing Shared Walls:" : "一键打通非承重共享墙："}
          </span>
          <div className="kj-quick-merge-chips">
            {walls
              .filter((w) => w.canMerge)
              .filter((w, idx, arr) => arr.findIndex((x) => x.roomIds.join("-") === w.roomIds.join("-")) === idx)
              .slice(0, 5)
              .map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className="kj-merge-chip"
                  data-testid={`quick-merge-${w.roomIds.join("-")}`}
                  onClick={() => handleMergeWall(w)}
                >
                  🔨 {w.label[lang]}
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Split Room with New Partition Wall */}
      <div className="kj-split-room-box">
        <div className="kj-split-row">
          <strong className="small">{COPY.splitTitle[lang]}</strong>
          <select
            data-testid="split-room-select"
            value={splitRoomId}
            onChange={(e) => setSplitRoomId(e.target.value)}
          >
            {draftFp.rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name[lang]} ({r.area}㎡)
              </option>
            ))}
          </select>
          <select
            data-testid="split-axis-select"
            value={splitAxis}
            onChange={(e) => setSplitAxis(e.target.value as "x" | "z")}
          >
            <option value="x">{lang === "en" ? "Vertical Wall" : "竖向隔墙"}</option>
            <option value="z">{lang === "en" ? "Horizontal Wall" : "横向隔墙"}</option>
          </select>
          <select
            data-testid="split-kind-select"
            value={splitKind}
            onChange={(e) => setSplitKind(e.target.value as RoomKind)}
          >
            {SPLIT_ROOM_KIND_OPTIONS.map((o) => (
              <option key={o.kind} value={o.kind}>
                {o.label[lang]}
              </option>
            ))}
          </select>
        </div>
        <div className="kj-split-slider-row">
          <input
            type="range"
            min={0.3}
            max={0.7}
            step={0.05}
            value={splitRatio}
            onChange={(e) => setSplitRatio(Number(e.target.value))}
          />
          <span className="tiny muted">{Math.round(splitRatio * 100)}%</span>
          <button
            type="button"
            className="btn-pill ghost small"
            data-testid="wall-split-room-btn"
            onClick={handleSplitRoom}
          >
            ＋ {COPY.splitBtn[lang]}
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div className={`kj-wall-feedback is-${feedback.tone}`} data-testid="wall-edit-feedback" role="status">
          {feedback.text}
        </div>
      )}

      {/* Footer Actions */}
      <div className="kj-wall-editor-footer">
        <button
          type="button"
          className="btn-pill ghost small"
          disabled={history.length === 0}
          data-testid="wall-edit-undo-btn"
          onClick={handleUndo}
        >
          ↩ {COPY.undo[lang]}
        </button>
        <button
          type="button"
          className="btn-pill ghost small"
          disabled={!hasChanges}
          data-testid="wall-edit-reset-btn"
          onClick={handleReset}
        >
          ↺ {COPY.reset[lang]}
        </button>
        <button
          type="button"
          className="btn-pill primary small"
          disabled={busy || !hasChanges}
          data-testid="wall-edit-apply-3d-btn"
          onClick={() => void handleApplyTo3D()}
        >
          ✨ {busy ? COPY.applying[lang] : COPY.apply[lang]}
        </button>
      </div>
    </div>
  );
}
