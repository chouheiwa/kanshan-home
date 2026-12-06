"use client";

// Item #160: Interactive Manual MEP Point Editor Card
// Supports adding custom points by room + kind, editing exact height (mm) & wall offset (cm),
// hiding/restoring auto points, clicking any row to fly 3D camera & highlight + real-time conflict badge.
import { useEffect, useMemo, useState } from "react";
import { DEVICE_LABEL, tr } from "@/lib/home/electric/labels";
import {
  HEIGHT_PRESETS_MM,
  MANUAL_POINT_KINDS,
  MANUAL_POINT_SPECS,
  type ManualMepPoint,
  type ManualPointKind,
  type PointOverride,
} from "@/lib/home/electric/manualTypes";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import { wallIndex } from "@/lib/home/electric/walls";
import type { MepFurnitureConflict } from "@/lib/home/mep/conflicts";
import { PLUMB_KIND_LABEL } from "@/lib/home/plumbing/labels";
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import type { Floorplan, Lang, Pt } from "@/lib/home/types";

type FocusTarget = { x: number; y?: number; z: number; distance?: number; label?: string; color?: string; radius?: number };

export function MepPointEditorCard({
  fp,
  plan,
  plumb,
  conflicts,
  lang,
  readOnlyPreview,
  onMutateElectric,
  onFocusPoint,
  onEnsureXray,
  externalFocusPointId,
  onClearExternalFocusPoint,
}: {
  fp: Floorplan;
  plan: ElectricalPlan;
  plumb: PlumbingPlan;
  conflicts: MepFurnitureConflict[];
  lang: Lang;
  readOnlyPreview: boolean;
  onMutateElectric: (patch: Record<string, unknown>) => void;
  onFocusPoint?: (target: FocusTarget | null) => void;
  onEnsureXray?: () => void;
  externalFocusPointId?: string | null;
  onClearExternalFocusPoint?: () => void;
}) {
  const isEn = lang === "en";
  const idx = useMemo(() => wallIndex(fp), [fp]);
  const [filterRoomId, setFilterRoomId] = useState<string>("all");
  const [addRoomId, setAddRoomId] = useState<string>(() => fp.rooms[0]?.id ?? "");
  const [addKind, setAddKind] = useState<ManualPointKind>("socket_5hole");
  const [addHeightMm, setAddHeightMm] = useState<number>(300);
  const [addOffsetCm, setAddOffsetCm] = useState<number>(80);
  const [addLabel, setAddLabel] = useState<string>("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    if (!externalFocusPointId) return;
    setFilterRoomId("all");
    setEditingId(externalFocusPointId);
    setActiveId(externalFocusPointId);
    onClearExternalFocusPoint?.();
  }, [externalFocusPointId, onClearExternalFocusPoint]);

  const conflictByPt = useMemo(() => {
    const map = new Map<string, MepFurnitureConflict>();
    for (const c of conflicts) map.set(c.pointId, c);
    return map;
  }, [conflicts]);

  const roomById = useMemo(() => new Map(fp.rooms.map((r) => [r.id, r])), [fp.rooms]);

  const editableRows = useMemo(() => {
    type Row = {
      id: string;
      manualId?: string;
      source: "auto" | "manual";
      overridden: boolean;
      roomId: string;
      roomName: string;
      label: string;
      spec: string;
      heightMm: number;
      offsetCm: number;
      wallIndex?: number;
      wallLenCm: number;
      at: Pt;
      h: number;
      trade: "electric" | "data" | "plumbing" | "gas";
      conflict?: MepFurnitureConflict;
    };
    const rows: Row[] = [];
    const seenManualIds = new Set<string>();

    for (const p of plan.points) {
      if (p.mount !== "wall" || p.device === "ac_outdoor") continue;
      if (filterRoomId !== "all" && p.roomId !== filterRoomId) continue;
      if (p.source === "manual") seenManualIds.add(p.id);
      const rWalls = idx.byRoom.get(p.roomId) ?? [];
      const w = rWalls.find((x) => x.index === p.wall) ?? rWalls[0];
      rows.push({
        id: p.id,
        manualId: p.source === "manual" ? p.id : undefined,
        source: p.source ?? "auto",
        overridden: Boolean(p.overridden),
        roomId: p.roomId,
        roomName: roomById.get(p.roomId)?.name[lang] ?? p.roomId,
        label: p.customLabel ?? (p.manualKind ? MANUAL_POINT_SPECS[p.manualKind].label[lang] : DEVICE_LABEL[p.device][lang]),
        spec: p.manualKind ? MANUAL_POINT_SPECS[p.manualKind].specText[lang] : (p.circuitId ?? p.cls),
        heightMm: Math.round(p.h * 1000),
        offsetCm: Math.round((p.s ?? 0) * 100),
        wallIndex: p.wall,
        wallLenCm: Math.round((w?.len ?? 3) * 100),
        at: p.at,
        h: p.h,
        trade: p.cls === "data" ? "data" : p.device === "gas_valve" ? "gas" : "electric",
        conflict: conflictByPt.get(p.id),
      });
    }

    for (const f of plumb.fixtures) {
      if (f.kind === "supply" || f.kind === "stack") continue;
      if (f.manualPointId && seenManualIds.has(f.manualPointId)) continue;
      if (filterRoomId !== "all" && f.roomId !== filterRoomId) continue;
      const rWalls = idx.byRoom.get(f.roomId) ?? [];
      const w = rWalls.find((x) => x.index === f.wall) ?? rWalls[0];
      rows.push({
        id: f.id,
        manualId: f.manualPointId,
        source: f.source ?? "auto",
        overridden: Boolean(f.overridden),
        roomId: f.roomId,
        roomName: roomById.get(f.roomId)?.name[lang] ?? f.roomId,
        label: f.customLabel ?? PLUMB_KIND_LABEL[f.kind][lang],
        spec: f.systems.join("/"),
        heightMm: Math.round(f.h * 1000),
        offsetCm: Math.round((f.s ?? 0) * 100),
        wallIndex: f.wall,
        wallLenCm: Math.round((w?.len ?? 3) * 100),
        at: f.at,
        h: f.h,
        trade: f.systems.includes("gas") ? "gas" : "plumbing",
        conflict: conflictByPt.get(f.id),
      });
    }

    // Put manual & overridden points first, then conflicts, then by room
    return rows.sort(
      (a, b) =>
        (b.source === "manual" ? 1 : 0) - (a.source === "manual" ? 1 : 0) ||
        (b.conflict ? 1 : 0) - (a.conflict ? 1 : 0) ||
        a.roomName.localeCompare(b.roomName),
    );
  }, [plan.points, plumb.fixtures, filterRoomId, idx, roomById, lang, conflictByPt]);

  const handleKindChange = (kind: ManualPointKind) => {
    setAddKind(kind);
    setAddHeightMm(MANUAL_POINT_SPECS[kind].defaultHeightMm);
  };

  const handleAddPoint = () => {
    const roomId = addRoomId || fp.rooms[0]?.id;
    if (!roomId) return;
    const roomWalls = idx.byRoom.get(roomId) ?? [];
    const defaultWall = [...roomWalls].sort((a, b) => b.len - a.len)[0];
    const id = `mp_${Date.now().toString(36).slice(-5)}_${Math.random().toString(36).slice(2, 5)}`;
    const nextPt: ManualMepPoint = {
      id,
      roomId,
      kind: addKind,
      heightMm: Math.max(50, Math.min(3500, Math.round(addHeightMm))),
      offsetCm: Math.max(15, Math.min(Math.round((defaultWall?.len ?? 4) * 100) - 15, Math.round(addOffsetCm))),
      ...(defaultWall ? { wallIndex: defaultWall.index } : {}),
      ...(addLabel.trim() ? { label: addLabel.trim().slice(0, 48) } : {}),
    };
    const nextList = [...(plan.settings.manualPoints ?? []), nextPt];
    onMutateElectric({ manualPoints: nextList });
    setAddLabel("");
    setActiveId(id);
    onEnsureXray?.();
    if (defaultWall) {
      const s = nextPt.offsetCm / 100;
      onFocusPoint?.({
        x: defaultWall.a.x + defaultWall.u.x * s,
        y: nextPt.heightMm / 1000,
        z: defaultWall.a.z + defaultWall.u.z * s,
        distance: 2.8,
        label: nextPt.label ?? MANUAL_POINT_SPECS[nextPt.kind].label[lang],
        color: "#10B981",
        radius: 0.22,
      });
    }
  };

  const handleUpdatePoint = (row: (typeof editableRows)[number], nextHeightMm: number, nextOffsetCm: number) => {
    const clampedH = Math.max(50, Math.min(3500, Math.round(nextHeightMm)));
    const clampedOff = Math.max(15, Math.min(Math.max(30, row.wallLenCm - 15), Math.round(nextOffsetCm)));
    if (row.source === "manual" && row.manualId) {
      const nextList = (plan.settings.manualPoints ?? []).map((mp) =>
        mp.id === row.manualId ? { ...mp, heightMm: clampedH, offsetCm: clampedOff } : mp,
      );
      onMutateElectric({ manualPoints: nextList });
    } else {
      const nextOv: Record<string, PointOverride> = {
        ...(plan.settings.pointOverrides ?? {}),
        [row.id]: {
          ...(plan.settings.pointOverrides?.[row.id] ?? {}),
          heightMm: clampedH,
          offsetCm: clampedOff,
        },
      };
      onMutateElectric({ pointOverrides: nextOv });
    }
    onEnsureXray?.();
    onFocusPoint?.({
      x: row.at.x,
      y: clampedH / 1000,
      z: row.at.z,
      distance: 2.7,
      label: `${row.label} · H=${clampedH}mm`,
      color: row.conflict ? "#EF4444" : "#0EA5E9",
      radius: 0.22,
    });
  };

  const handleDeleteOrHide = (row: (typeof editableRows)[number]) => {
    if (row.source === "manual" && row.manualId) {
      const nextList = (plan.settings.manualPoints ?? []).filter((mp) => mp.id !== row.manualId);
      onMutateElectric({ manualPoints: nextList });
    } else {
      const nextHidden = [...new Set([...(plan.settings.hiddenAutoPointIds ?? []), row.id])];
      onMutateElectric({ hiddenAutoPointIds: nextHidden });
    }
    if (editingId === row.id) setEditingId(null);
  };

  const handleRestoreAllHidden = () => {
    onMutateElectric({ hiddenAutoPointIds: [] });
  };

  const hiddenCount = (plan.settings.hiddenAutoPointIds ?? []).length;
  const visibleRows = editableRows.slice(0, 28);

  return (
    <div className="soft-card elec-card mep-point-editor-card" data-testid="mep-point-editor-card">
      <div className="row-between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <h4 className="serif" style={{ margin: 0 }}>
            {tr("Manual MEP Point Editor (3D Sync)", "水电点位手动增删改（实时联动 3D）", "水電點位手動增刪改", "水電ポイント手動編集（3D連動）")[lang]}
          </h4>
          <p className="muted tiny" style={{ margin: "3px 0 0" }}>
            {readOnlyPreview
              ? (isEn ? "Public demo interactive preview (edits sync live to 3D; sign in to save)." : "示范屋实时体验模式：增改高度/偏移实时联动 3D 视口（登录后可保存入库）。")
              : (isEn ? "Add points, fine-tune height (mm) & wall offset (cm), or click any row to fly 3D camera & re-check cabinet clashes." : "支持按房间一键新增点位、精调离地高度(mm)与沿墙偏移(cm)，点击任意行 3D 平滑飞镜并复算遮挡冲突。")}
          </p>
        </div>
        <span className="mep-badge-pill">
          {plan.totals.manualPoints > 0
            ? (isEn ? `${plan.totals.manualPoints} manual` : `已增 ${plan.totals.manualPoints} 个自定义点`)
            : (isEn ? `${editableRows.length} wall pts` : `共 ${editableRows.length} 个墙面点位`)}
        </span>
      </div>

      {/* Quick Add Point Bar */}
      <div className="mep-add-point-box" data-testid="mep-add-point-form">
        <div className="mep-add-grid">
          <label className="mep-mini-field">
            <span>{isEn ? "Room" : "房间"}</span>
            <select value={addRoomId} onChange={(e) => setAddRoomId(e.target.value)} data-testid="mep-add-room">
              {fp.rooms.map((r) => (
                <option key={r.id} value={r.id}>{r.name[lang]}</option>
              ))}
            </select>
          </label>
          <label className="mep-mini-field">
            <span>{isEn ? "Point Type" : "点位类型"}</span>
            <select value={addKind} onChange={(e) => handleKindChange(e.target.value as ManualPointKind)} data-testid="mep-add-kind">
              {MANUAL_POINT_KINDS.map((k) => (
                <option key={k} value={k}>{MANUAL_POINT_SPECS[k].label[lang]}</option>
              ))}
            </select>
          </label>
          <label className="mep-mini-field">
            <span>{isEn ? "Height (mm)" : "离地高度 (mm)"}</span>
            <input
              type="number"
              min={50}
              max={3500}
              step={50}
              value={addHeightMm}
              onChange={(e) => setAddHeightMm(Number(e.target.value) || 300)}
              data-testid="mep-add-height"
            />
          </label>
          <label className="mep-mini-field">
            <span>{isEn ? "Wall offset (cm)" : "沿墙偏移 (cm)"}</span>
            <input
              type="number"
              min={15}
              max={1200}
              step={10}
              value={addOffsetCm}
              onChange={(e) => setAddOffsetCm(Number(e.target.value) || 60)}
              data-testid="mep-add-offset"
            />
          </label>
        </div>

        {/* Standard Height Preset Chips */}
        <div className="mep-height-presets" role="group" aria-label={isEn ? "Height presets" : "常用高度预设"}>
          {HEIGHT_PRESETS_MM.slice(0, 6).map((hp) => (
            <button
              key={hp.mm}
              type="button"
              className={`mep-preset-chip${addHeightMm === hp.mm ? " on" : ""}`}
              onClick={() => setAddHeightMm(hp.mm)}
            >
              {hp.label[lang]}
            </button>
          ))}
        </div>

        <div className="mep-add-footer">
          <input
            type="text"
            className="mep-label-input"
            placeholder={isEn ? "Optional label (e.g. Zero-built-in fridge side socket)" : "可选功能备注（如：零嵌冰箱侧面插座）"}
            value={addLabel}
            onChange={(e) => setAddLabel(e.target.value)}
            maxLength={48}
          />
          <button type="button" className="btn-pill small" onClick={handleAddPoint} data-testid="mep-add-point-btn">
            ＋ {isEn ? "Add & Snap to Wall" : "一键新增吸附墙面"}
          </button>
        </div>
      </div>

      {/* Room Filter + Restore Hidden */}
      <div className="row-between" style={{ marginTop: 10, gap: 6, flexWrap: "wrap" }}>
        <div className="mep-room-filter">
          <button type="button" className={`mep-preset-chip${filterRoomId === "all" ? " on" : ""}`} onClick={() => setFilterRoomId("all")}>
            {isEn ? "All rooms" : "全屋"} ({editableRows.length})
          </button>
          {fp.rooms.map((r) => (
            <button
              key={r.id}
              type="button"
              className={`mep-preset-chip${filterRoomId === r.id ? " on" : ""}`}
              onClick={() => setFilterRoomId(r.id)}
            >
              {r.name[lang]}
            </button>
          ))}
        </div>
        {hiddenCount > 0 && (
          <button type="button" className="link-btn tiny" onClick={handleRestoreAllHidden}>
            ↺ {isEn ? `Restore ${hiddenCount} hidden` : `恢复 ${hiddenCount} 个已隐藏自动点`}
          </button>
        )}
      </div>

      {/* Editable Point List */}
      <div className="mep-point-list" data-testid="mep-point-list">
        {visibleRows.map((row) => {
          const isEditing = editingId === row.id;
          const isActive = activeId === row.id;
          return (
            <div key={row.id} className={`mep-pt-row${isActive ? " active" : ""}${row.conflict ? " conflict" : ""}`}>
              <div
                className="mep-pt-main"
                role="button"
                tabIndex={0}
                onClick={() => {
                  setActiveId(row.id);
                  onEnsureXray?.();
                  onFocusPoint?.({
                    x: row.at.x,
                    y: row.h,
                    z: row.at.z,
                    distance: 2.6,
                    label: `${row.roomName} · ${row.label} (H=${row.heightMm}mm)`,
                    color: row.conflict ? "#EF4444" : row.source === "manual" ? "#10B981" : "#3B82F6",
                    radius: 0.22,
                  });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.currentTarget.click();
                  }
                }}
              >
                <div className="mep-pt-title">
                  <strong>{row.label}</strong>
                  <span className="mep-pt-room">{row.roomName}</span>
                  {row.source === "manual" && <span className="mep-tag manual">{isEn ? "Manual" : "自定义"}</span>}
                  {row.overridden && <span className="mep-tag edited">{isEn ? "Edited" : "已调高度"}</span>}
                  {row.conflict && <span className="mep-tag clash">⚠ {isEn ? "Blocked" : "柜体遮挡"}</span>}
                </div>
                <div className="mep-pt-meta muted tiny">
                  <span>H = <b>{row.heightMm} mm</b></span>
                  <span>·</span>
                  <span>{isEn ? "Offset" : "沿墙"} <b>{row.offsetCm} cm</b></span>
                  <span>·</span>
                  <span>{row.spec}</span>
                </div>
              </div>
              <div className="mep-pt-actions">
                <button
                  type="button"
                  className="mep-icon-btn"
                  title={isEn ? "Edit height & wall offset" : "调整高度与沿墙偏移"}
                  onClick={() => setEditingId(isEditing ? null : row.id)}
                  data-testid={`mep-edit-pt-${row.id}`}
                >
                  {isEditing ? "✓" : "✎"}
                </button>
                <button
                  type="button"
                  className="mep-icon-btn danger"
                  title={row.source === "manual" ? (isEn ? "Delete" : "删除") : (isEn ? "Hide auto point" : "隐藏此点")}
                  onClick={() => handleDeleteOrHide(row)}
                  data-testid={`mep-del-pt-${row.id}`}
                >
                  ✕
                </button>
              </div>
              {isEditing && (
                <div className="mep-pt-inline-edit">
                  <label>
                    <span>{isEn ? "Height (mm)" : "离地高度 (mm)"}</span>
                    <input
                      type="number"
                      min={50}
                      max={3500}
                      step={50}
                      defaultValue={row.heightMm}
                      onBlur={(e) => handleUpdatePoint(row, Number(e.target.value) || row.heightMm, row.offsetCm)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          handleUpdatePoint(row, Number((e.target as HTMLInputElement).value) || row.heightMm, row.offsetCm);
                        }
                      }}
                    />
                  </label>
                  <label>
                    <span>{isEn ? "Wall offset (cm)" : "沿墙偏移 (cm)"} ({row.offsetCm}/{row.wallLenCm})</span>
                    <input
                      type="range"
                      min={15}
                      max={Math.max(30, row.wallLenCm - 15)}
                      step={5}
                      value={row.offsetCm}
                      onChange={(e) => handleUpdatePoint(row, row.heightMm, Number(e.target.value))}
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })}
        {editableRows.length > visibleRows.length && (
          <p className="muted tiny" style={{ margin: "6px 0 0", textAlign: "center" }}>
            {isEn
              ? `Showing ${visibleRows.length} of ${editableRows.length} points — filter by room above or view full Handover Sheet.`
              : `当前展示前 ${visibleRows.length} / ${editableRows.length} 个点位，可按房间筛选或在「交底高度表」查看全屋明细。`}
          </p>
        )}
      </div>
    </div>
  );
}
