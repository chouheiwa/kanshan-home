"use client";

// Item #160: Worker Wall-Printable《分房间水电点位高度交底表》(Room-by-Room MEP Height Handover Sheet)
// Supports inline grouped table preview, click-to-fly 3D camera, standalone print preview window & CSV export.
import { useState } from "react";
import { buildHandoverPrintHtml, type MepHandoverSheet } from "@/lib/home/electric/handover";
import { tr } from "@/lib/home/electric/labels";
import type { Lang } from "@/lib/home/types";

type FocusTarget = { x: number; y?: number; z: number; distance?: number; label?: string; color?: string; radius?: number };

export function MepHandoverSheetCard({
  sheet,
  projectTitle,
  lang,
  onFocusPoint,
  onEnsureXray,
}: {
  sheet: MepHandoverSheet;
  projectTitle: string;
  lang: Lang;
  onFocusPoint?: (target: FocusTarget | null) => void;
  onEnsureXray?: () => void;
}) {
  const isEn = lang === "en";
  const [selectedRoomId, setSelectedRoomId] = useState<string>("all");
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);

  const visibleGroups =
    selectedRoomId === "all"
      ? sheet.rooms
      : sheet.rooms.filter((g) => g.roomId === selectedRoomId);

  const handleDownloadCsv = () => {
    const blob = new Blob([sheet.csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mep-handover-heights-${sheet.generatedDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOpenPrintWindow = () => {
    const html = buildHandoverPrintHtml(sheet, projectTitle, lang);
    const win = window.open("", "_blank", "noopener,noreferrer");
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      setPrintPreviewOpen(true);
    }
  };

  return (
    <div className="soft-card elec-card mep-handover-card" data-testid="mep-handover-sheet-card">
      <div className="row-between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <h4 className="serif" style={{ margin: 0 }}>
            {tr("Room-by-Room MEP Height Handover Sheet (Worker Wall-Print)", "《分房间水电点位高度交底表》（工人贴墙弹线版）", "《分房間水電點位高度交底表》", "部屋別 設備高さ施工指示表")[lang]}
          </h4>
          <p className="muted tiny" style={{ margin: "3px 0 0" }}>
            {isEn
              ? `${sheet.summary.totalPoints} points across ${sheet.rooms.length} rooms · Standard ${sheet.standardCode} · Click any row to fly 3D camera.`
              : `共 ${sheet.rooms.length} 个空间 · ${sheet.summary.totalPoints} 个水电点位（含 ${sheet.summary.multiWayGroups} 组双/三控、${sheet.summary.manualPoints} 个自定义点位）· 点击任意行 3D 飞镜定位。`}
          </p>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-pill small"
            data-testid="mep-handover-print-btn"
            onClick={() => setPrintPreviewOpen((v) => !v)}
          >
            🖨 {printPreviewOpen ? (isEn ? "Close Print Preview" : "收起打印排版预览") : (isEn ? "Print Layout Preview" : "贴墙打印排版预览")}
          </button>
          <button
            type="button"
            className="btn-pill ghost small"
            data-testid="mep-handover-window-print-btn"
            onClick={handleOpenPrintWindow}
          >
            ↗ {isEn ? "Print / PDF" : "独立打印/PDF"}
          </button>
          <button
            type="button"
            className="btn-pill ghost small"
            data-testid="mep-handover-csv-btn"
            onClick={handleDownloadCsv}
          >
            ⬇ CSV
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="mep-kpi-strip" style={{ marginTop: 10 }}>
        <div>
          <span>{isEn ? "Total pts" : "总点位"}</span>
          <strong>{sheet.summary.totalPoints}</strong>
        </div>
        <div>
          <span>{isEn ? "Elec / Data" : "强弱电"}</span>
          <strong>{sheet.summary.electricPoints}</strong>
        </div>
        <div>
          <span>{isEn ? "Plumb / Gas" : "水路燃气"}</span>
          <strong>{sheet.summary.plumbingGasPoints}</strong>
        </div>
        <div>
          <span>{isEn ? "Clashes" : "遮挡复核"}</span>
          <strong style={{ color: sheet.summary.conflictCount > 0 ? "#b91c1c" : "#15803d" }}>
            {sheet.summary.conflictCount}
          </strong>
        </div>
      </div>

      {/* Room Filter Pills */}
      <div className="mep-room-filter" style={{ marginTop: 10 }}>
        <button type="button" className={`mep-preset-chip${selectedRoomId === "all" ? " on" : ""}`} onClick={() => setSelectedRoomId("all")}>
          {isEn ? "All rooms" : "全部房间"} ({sheet.summary.totalPoints})
        </button>
        {sheet.rooms.map((g) => (
          <button
            key={g.roomId}
            type="button"
            className={`mep-preset-chip${selectedRoomId === g.roomId ? " on" : ""}`}
            onClick={() => setSelectedRoomId(g.roomId)}
          >
            {g.roomName[lang]} ({g.rows.length})
          </button>
        ))}
      </div>

      {/* Printable Wall-Poster Preview Frame (when toggled) */}
      {printPreviewOpen && (
        <div className="mep-print-sheet-preview" data-testid="mep-handover-print-preview">
          <div className="mep-print-sheet-head">
            <div>
              <strong>{isEn ? `SITE HANDOVER SHEET · ${projectTitle}` : `施工现场贴墙交底表 · ${projectTitle}`}</strong>
              <span className="muted tiny" style={{ marginLeft: 8 }}>{sheet.standardCode} · {sheet.generatedDate}</span>
            </div>
            <button type="button" className="btn-pill small" onClick={handleOpenPrintWindow}>
              🖨 {isEn ? "Print A4 Landscape" : "打印 A4 横版贴墙"}
            </button>
          </div>
          <p className="tiny muted" style={{ margin: "4px 0 8px" }}>
            {isEn
              ? "Chalk-line reference: all heights measured from finished floor level (FFL). Confirm zero-built-in fridge & dishwasher offset before wall chasing."
              : "弹线施工说明：以下离地高度均以完成面（FFL）起算；零嵌冰箱、嵌入式洗碗机/蒸烤箱务必按右侧备注偏置留位，开槽前与全屋定制图纸二次核对。"}
          </p>
        </div>
      )}

      {/* Room-Grouped Handover Tables */}
      <div className="mep-handover-groups">
        {visibleGroups.map((grp) => (
          <div key={grp.roomId} className="mep-handover-room-block">
            <div className="mep-handover-room-bar">
              <strong>{grp.roomName[lang]}</strong>
              <span className="muted tiny">{grp.areaM2} ㎡ · {grp.rows.length} {isEn ? "points" : "个点位"}</span>
            </div>
            <div className="elec-table-wrap">
              <table className="elec-table mep-handover-table">
                <thead>
                  <tr>
                    <th>{isEn ? "Code" : "编号"}</th>
                    <th>{isEn ? "Point" : "功能名称"}</th>
                    <th>{isEn ? "Spec / Circuit" : "规格与回路"}</th>
                    <th>{isEn ? "Height" : "离地高度"}</th>
                    <th>{isEn ? "Wall / Offset" : "墙面 / 距角"}</th>
                    <th>{isEn ? "Control & Notes" : "双控与施工注意"}</th>
                  </tr>
                </thead>
                <tbody>
                  {grp.rows.map((r) => (
                    <tr
                      key={r.code}
                      className={`mep-clickable-row${r.hasConflict ? " mep-row-conflict" : ""}`}
                      onClick={() => {
                        onEnsureXray?.();
                        onFocusPoint?.({
                          x: r.at.x,
                          y: r.h,
                          z: r.at.z,
                          distance: 2.6,
                          label: `${r.code} ${r.label} · H=${r.heightMm}mm`,
                          color: r.hasConflict ? "#EF4444" : "#0F766E",
                          radius: 0.22,
                        });
                      }}
                    >
                      <td className="mono"><strong>{r.code}</strong></td>
                      <td>
                        <strong>{r.label}</strong>
                        {r.source === "manual" && <span className="mep-tag manual" style={{ marginLeft: 4 }}>{isEn ? "Manual" : "自定义"}</span>}
                      </td>
                      <td>
                        <div>{r.spec}</div>
                        <div className="muted tiny">{r.circuitOrSystem}</div>
                      </td>
                      <td className="mono"><strong style={{ color: "#0f5132" }}>{r.heightMm} mm</strong></td>
                      <td className="mono tiny">{r.wallLabel} · {r.offsetCm} cm</td>
                      <td className="tiny">
                        {r.controlLink !== "—" && <div style={{ color: "#b45309", fontWeight: 600 }}>🔀 {r.controlLink}</div>}
                        <div>{r.constructionNote}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
