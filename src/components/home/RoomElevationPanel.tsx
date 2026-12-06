"use client";

// Item #170: Interactive Per-Room 4-Way Wall Elevation Construction Drawing Viewer (A-North / B-South / C-East / D-West).
// Pure client-side SVG/PDF/DXF rendering; strictly share-token safe (never receives designId) and 100% brand-neutral.

import { useMemo, useState } from "react";
import {
  buildAllRoomElevations,
  DIRECTION_META,
  ELEVATION_DIRECTIONS,
  exportRoomElevationsDxf,
  renderWallElevationSvg,
  type ElevationDirection,
  type RoomWallElevation,
} from "@/lib/home/elevations";
import { findItem } from "@/lib/home/catalog";
import { tr } from "@/lib/home/electric/labels";
import { electricalPlan, type ElectricalPlan } from "@/lib/home/electric/plan";
import { exportRoomElevationsPdf } from "@/lib/home/plan2d/sheetPack";
import { plumbingPlan, type PlumbingPlan } from "@/lib/home/plumbing/plan";
import type { CabinetSettings } from "@/lib/home/cabinet/types";
import type { CeilingWallSettings } from "@/lib/home/ceilingWall/types";
import type { OpeningsSettings } from "@/lib/home/openings/types";
import type { SurfaceFinishesState } from "@/lib/home/surfaceBrush";
import type {
  CatalogItem,
  ElectricSettings,
  Finishes,
  Floorplan,
  I18n,
  Lang,
  Placement,
  Units,
  UtilityPoint,
} from "@/lib/home/types";
import { useAuth } from "@/components/auth/AuthProvider";

const COPY = {
  title: tr(
    "4-Way Room Wall Elevations (A / B / C / D)",
    "分房间四向墙面立面施工图 (A/B/C/D)",
    "分房間四向牆面立面施工圖 (A/B/C/D)",
    "部屋別 4方向壁面立面図 (A/B/C/D)",
  ),
  subtitle: tr(
    "Auto-generated North/South/East/West elevations with ceiling drops, finishes, cabinets, window mullions & mm MEP heights.",
    "自动汇总吊顶标高、单面饰面色号、定制柜、门窗分格与 86 插座/开关精确离地毫米尺寸线。",
    "自動匯總吊頂標高、單面飾面色號、訂造櫃、門窗分格與 86 插座/開關精確離地毫米尺寸線。",
    "天井高・壁仕上・造作収納・窓分割・コンセント高さ(mm)を4方向で自動生成します。",
  ),
  viewSingle: tr("Single Wall", "单面详图", "單面詳圖", "単面詳細"),
  viewGrid: tr("4-Way 2×2", "四向总览", "四向總覽", "4面一覧"),
  focus3d: tr("Focus 3D Camera on Wall", "3D 镜头正对该墙", "3D 鏡頭正對該牆", "3Dカメラをこの壁へ"),
  exportPdf: tr("Export Elevations PDF", "导出四向立面 PDF", "匯出四向立面 PDF", "立面図PDF出力"),
  exportDxf: tr("Export Elevations DXF", "导出四向立面 DXF", "匯出四向立面 DXF", "立面図DXF出力"),
  exportSvg: tr("Save SVG", "保存 SVG", "儲存 SVG", "SVG保存"),
  wallDim: tr("Wall Span × Height", "墙宽 × 层高", "牆寬 × 層高", "壁幅 × 天井高"),
  clearH: tr("Ceiling Clear Height", "吊顶净高", "吊頂淨高", "天井有効高"),
  finish: tr("Wall Finish", "单面墙饰面", "單面牆飾面", "壁仕上げ"),
  mepTitle: tr("MEP 86-Box & Plumbing Elevation Points (mm)", "该墙面水电点位与离地高度（mm）", "該牆面水電點位與離地高度（mm）", "壁面設備ポイント高さ（mm）"),
  noMep: tr("No wall-mounted MEP boxes on this face", "该墙面暂无挂墙水电点位", "該牆面暫無掛牆水電點位", "この壁面に設備ポイントはありません"),
  openingsLabel: tr("Openings", "门窗洞口", "門窗洞口", "開口部"),
  cabinetsLabel: tr("Cabinets", "贴墙定制柜", "貼牆訂造櫃", "壁面収納"),
} satisfies Record<string, I18n>;

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type RoomElevationPanelProps = {
  fp: Floorplan;
  placements?: Placement[];
  catalog?: CatalogItem[] | Map<string, CatalogItem>;
  finishes?: Finishes;
  surfaceFinishes?: SurfaceFinishesState;
  ceilingWall?: CeilingWallSettings;
  cabinets?: CabinetSettings;
  openings?: OpeningsSettings;
  electricSettings?: ElectricSettings;
  utilityPoints?: UtilityPoint[];
  elecPlan?: ElectricalPlan;
  plumbPlan?: PlumbingPlan;
  market?: string;
  ceilingH?: number;
  lang: Lang;
  units?: Units;
  compact?: boolean;
  requireLogin?: boolean;
  /** Clicking a wall card or "Focus 3D Camera" flies the 3D camera directly in front of that wall. */
  onFocusWallCamera?: (elev: RoomWallElevation) => void;
};

export function RoomElevationPanel(props: RoomElevationPanelProps) {
  const {
    fp,
    placements = [],
    catalog,
    finishes,
    surfaceFinishes,
    ceilingWall,
    cabinets,
    openings,
    electricSettings,
    utilityPoints,
    elecPlan: providedElec,
    plumbPlan: providedPlumb,
    market = "CN",
    ceilingH,
    lang,
    units = "metric",
    compact = false,
    requireLogin = false,
    onFocusWallCamera,
  } = props;

  const { requireAuth } = useAuth();
  const [selectedRoomId, setSelectedRoomId] = useState<string>(() => fp.rooms[0]?.id ?? "");
  const [direction, setDirection] = useState<ElevationDirection>("A");
  const [viewMode, setViewMode] = useState<"single" | "grid">("single");
  const [busy, setBusy] = useState<"pdf" | "dxf" | null>(null);

  const lookup = useMemo(() => {
    if (!catalog) return findItem;
    const map = catalog instanceof Map ? catalog : new Map(catalog.map((c) => [c.id, c]));
    return (id: string) => map.get(id) ?? findItem(id);
  }, [catalog]);

  const effectiveElec = useMemo(() => {
    if (providedElec) return providedElec;
    return electricalPlan({
      fp,
      placements,
      utilityPoints,
      settings: electricSettings,
      market,
      lookup,
    });
  }, [providedElec, fp, placements, utilityPoints, electricSettings, market, lookup]);

  const effectivePlumb = useMemo(() => {
    if (providedPlumb) return providedPlumb;
    return plumbingPlan({
      fp,
      utilityPoints,
      settings: electricSettings,
      market,
    });
  }, [providedPlumb, fp, utilityPoints, electricSettings, market]);

  const allRooms = useMemo(
    () =>
      buildAllRoomElevations({
        fp,
        placements,
        lookup,
        finishes,
        surfaceFinishes,
        ceilingWall,
        cabinets,
        openings,
        elecPlan: effectiveElec,
        plumbPlan: effectivePlumb,
        ceilingH: ceilingH ?? ceilingWall?.ceilingHeightM ?? electricSettings?.ceilingH,
      }),
    [fp, placements, lookup, finishes, surfaceFinishes, ceilingWall, cabinets, openings, effectiveElec, effectivePlumb, ceilingH, electricSettings?.ceilingH],
  );

  const activeRoom = allRooms.find((r) => r.roomId === selectedRoomId) ?? allRooms[0] ?? null;
  const activeWall = activeRoom ? activeRoom.walls[direction] : null;

  const activeSvg = useMemo(
    () => (activeWall ? renderWallElevationSvg(activeWall, { lang, width: 760, height: 430 }) : ""),
    [activeWall, lang],
  );

  const gridSvgs = useMemo(() => {
    if (!activeRoom || viewMode !== "grid") return [];
    return activeRoom.ordered.map((elev) => ({
      elev,
      svg: renderWallElevationSvg(elev, { lang, width: 520, height: 320, compact: true }),
    }));
  }, [activeRoom, viewMode, lang]);

  const guarded = (label: string, fn: () => void | Promise<void>) => {
    if (!requireLogin) {
      void fn();
      return;
    }
    void requireAuth({
      actionLabel: label,
      reason: "免费登录即可导出无水印四向立面施工图 PDF / DXF 工程图纸。",
      onAuthed: () => fn(),
    });
  };

  const handleDownloadPdf = async () => {
    setBusy("pdf");
    try {
      const bytes = await exportRoomElevationsPdf({
        fp,
        projectName: fp.name[lang] || fp.name.en,
        market,
        lang,
        units,
        placements,
        lookup,
        cabinets,
        ceilingWall,
        openings,
        surfaceFinishes,
        finishes,
        electrical: effectiveElec,
        plumbing: effectivePlumb,
        ceilingH: ceilingH ?? ceilingWall?.ceilingHeightM ?? electricSettings?.ceilingH,
      });
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      triggerDownload(new Blob([copy], { type: "application/pdf" }), `kanshan-${fp.id}-4way-elevations.pdf`);
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadDxf = () => {
    setBusy("dxf");
    try {
      const dxf = exportRoomElevationsDxf(allRooms, fp.name.en || fp.id);
      triggerDownload(new Blob([dxf], { type: "application/dxf;charset=utf-8" }), `kanshan-${fp.id}-4way-elevations.dxf`);
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadSvg = () => {
    if (!activeWall || !activeSvg) return;
    triggerDownload(
      new Blob([activeSvg], { type: "image/svg+xml;charset=utf-8" }),
      `kanshan-${activeWall.roomId}-${activeWall.direction}.svg`,
    );
  };

  if (!activeRoom || !activeWall) return null;

  return (
    <div className={`elev4-panel${compact ? " is-compact" : ""}`} data-testid="room-elevation-panel">
      <div className="soft-card elev4-header-card">
        <div className="row-between" style={{ gap: 8, flexWrap: "wrap" }}>
          <div>
            <h3 className="serif" style={{ margin: 0, fontSize: compact ? 16 : 15 }}>{COPY.title[lang]}</h3>
            <p className="muted tiny" style={{ margin: "3px 0 0" }}>{COPY.subtitle[lang]}</p>
          </div>
          <div className="elev4-view-toggle" role="group">
            <button
              type="button"
              className={`btn-pill ghost small${viewMode === "single" ? " active-chip" : ""}`}
              aria-pressed={viewMode === "single"}
              data-testid="elev-mode-single"
              onClick={() => setViewMode("single")}
            >
              {COPY.viewSingle[lang]}
            </button>
            <button
              type="button"
              className={`btn-pill ghost small${viewMode === "grid" ? " active-chip" : ""}`}
              aria-pressed={viewMode === "grid"}
              data-testid="elev-mode-grid"
              onClick={() => setViewMode("grid")}
            >
              {COPY.viewGrid[lang]}
            </button>
          </div>
        </div>

        {/* Room selector pills */}
        <div className="elev4-pill-row" role="tablist" aria-label="Room selector" data-testid="elev-room-tabs">
          {allRooms.map((r) => (
            <button
              key={r.roomId}
              type="button"
              role="tab"
              aria-selected={r.roomId === activeRoom.roomId}
              className={`scope-chip${r.roomId === activeRoom.roomId ? " active" : ""}`}
              data-testid={`elev-room-${r.roomId}`}
              onClick={() => setSelectedRoomId(r.roomId)}
            >
              {r.roomName[lang]} · {r.areaM2}㎡
            </button>
          ))}
        </div>

        {/* A/B/C/D Direction selector tabs */}
        <div className="elev4-dir-row" role="tablist" aria-label="Wall direction" data-testid="elev-dir-tabs">
          {ELEVATION_DIRECTIONS.map((dir) => {
            const w = activeRoom.walls[dir];
            const active = direction === dir && viewMode === "single";
            return (
              <button
                key={dir}
                type="button"
                role="tab"
                aria-selected={active}
                className={`elev4-dir-btn${active ? " active" : ""}`}
                data-testid={`elev-dir-${dir}`}
                onClick={() => {
                  setDirection(dir);
                  setViewMode("single");
                  onFocusWallCamera?.(w);
                }}
              >
                <b>{DIRECTION_META[dir].short[lang]}</b>
                <small>{w.lengthMm}mm · {w.mepPoints.length}点</small>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Vector Blueprint Canvas */}
      {viewMode === "single" ? (
        <div className="soft-card elev4-canvas-card">
          <div
            className="elev4-svg-frame"
            data-testid="elev-svg-preview"
            onClick={() => onFocusWallCamera?.(activeWall)}
            title={onFocusWallCamera ? COPY.focus3d[lang] : undefined}
            dangerouslySetInnerHTML={{ __html: activeSvg }}
          />

          <div className="elev4-meta-strip">
            <div className="elev4-kpi">
              <small>{COPY.wallDim[lang]}</small>
              <b>{activeWall.lengthMm} × {activeWall.ceilingHeightMm} mm</b>
            </div>
            <div className="elev4-kpi">
              <small>{COPY.clearH[lang]}</small>
              <b style={{ color: "#2563EB" }}>{activeWall.clearCeilingHeightMm} mm</b>
            </div>
            <div className="elev4-kpi">
              <small>{COPY.finish[lang]}</small>
              <b>
                <i className="elev4-swatch" style={{ background: activeWall.wallFinish.swatchHex }} />
                {activeWall.wallFinish.name[lang]} ({activeWall.wallFinish.code})
              </b>
            </div>
            <div className="elev4-kpi">
              <small>{COPY.openingsLabel[lang]} / {COPY.cabinetsLabel[lang]}</small>
              <b>{activeWall.openings.length} / {activeWall.cabinets.length}</b>
            </div>
          </div>

          {/* MEP mm heights table/chips */}
          <div className="elev4-mep-block" data-testid="elev-mep-heights">
            <div className="tiny muted" style={{ fontWeight: 600, marginBottom: 6 }}>{COPY.mepTitle[lang]}</div>
            {activeWall.mepPoints.length === 0 ? (
              <span className="muted tiny">{COPY.noMep[lang]}</span>
            ) : (
              <div className="elev4-mep-chips">
                {activeWall.mepPoints.map((pt) => (
                  <span key={pt.id} className="elev4-mep-chip" style={{ borderColor: pt.color }}>
                    <b style={{ color: pt.color }}>{pt.code}</b>
                    <span>{pt.label[lang]}</span>
                    <code>{pt.heightMm}mm</code>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Actions bar */}
          <div className="elev4-actions">
            {onFocusWallCamera && (
              <button
                type="button"
                className="btn-pill primary small"
                data-testid="elev-focus-3d-btn"
                onClick={() => onFocusWallCamera(activeWall)}
              >
                🎯 {COPY.focus3d[lang]}
              </button>
            )}
            <button
              type="button"
              className="btn-pill ghost small"
              disabled={busy !== null}
              data-testid="elev-export-pdf-btn"
              onClick={() => guarded(COPY.exportPdf[lang], handleDownloadPdf)}
            >
              {busy === "pdf" ? "…" : COPY.exportPdf[lang]}
            </button>
            <button
              type="button"
              className="btn-pill ghost small"
              disabled={busy !== null}
              data-testid="elev-export-dxf-btn"
              onClick={() => guarded(COPY.exportDxf[lang], handleDownloadDxf)}
            >
              {busy === "dxf" ? "…" : COPY.exportDxf[lang]}
            </button>
            <button
              type="button"
              className="btn-pill ghost small"
              data-testid="elev-export-svg-btn"
              onClick={handleDownloadSvg}
            >
              {COPY.exportSvg[lang]}
            </button>
          </div>
        </div>
      ) : (
        <div className="elev4-grid-2x2" data-testid="elev-grid-2x2">
          {gridSvgs.map(({ elev, svg }) => (
            <button
              key={elev.direction}
              type="button"
              className="soft-card elev4-grid-card"
              data-testid={`elev-grid-card-${elev.direction}`}
              onClick={() => {
                setDirection(elev.direction);
                setViewMode("single");
                onFocusWallCamera?.(elev);
              }}
            >
              <div className="elev4-svg-frame" dangerouslySetInnerHTML={{ __html: svg }} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
