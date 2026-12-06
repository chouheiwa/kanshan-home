"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { exportPlanToDxf } from "@/lib/home/plan2d/dxfExport";
import { exportConstructionPackDxf, exportConstructionPackPdf, exportRoomElevationsPdf } from "@/lib/home/plan2d/sheetPack"; // Stage 7 + Item #170
import { exportMarkedPdf } from "@/lib/home/takeoff/markedPdf";
import type { ScaleProvenance } from "@/lib/home/takeoff/scale";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import type { HeatingPlan } from "@/lib/home/heating/types"; // Stage 7
import type { LevelsSettings } from "@/lib/home/levels/types";
import type { OpeningsSettings } from "@/lib/home/openings/types"; // Item #170
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import type { CabinetSettings } from "@/lib/home/cabinet/types"; // Stage 7
import type { CeilingWallSettings } from "@/lib/home/ceilingWall/types"; // Stage 5 + 7 synergy
import type { RenovationSettings } from "@/lib/home/renovation/types"; // Stage 11
import type { SurfaceFinishesState } from "@/lib/home/surfaceBrush"; // Item #170
import type { ThemeMetadata } from "@/lib/home/themes/types"; // Stage 7
import type { TilingSettings } from "@/lib/home/tiling/types"; // Stage 7
import type { CatalogItem, Finishes, Floorplan, Lang, Placement, Units, WallClue } from "@/lib/home/types";

export function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  const { requireAuth } = useAuth();
  const [ok, setOk] = useState(false);
  return (
    <button
      className="btn small-btn no-print"
      onClick={() => {
        void requireAuth({
          actionLabel: label,
          reason: "请先登录后再复制方案或询价内容。",
          onAuthed: async () => {
            try {
              await navigator.clipboard.writeText(text);
              setOk(true);
              setTimeout(() => setOk(false), 1500);
            } catch {}
          },
        });
      }}
    >
      {ok ? done : label}
    </button>
  );
}

export function PrintButton({
  label,
  requireLogin = false,
  shareMode = false,
  lang = "zh-Hans",
}: {
  label: string;
  requireLogin?: boolean;
  shareMode?: boolean;
  lang?: Lang;
}) {
  const { user, requireAuth } = useAuth();
  const lockedGuestShare = shareMode && requireLogin && !user;
  const lockedTip =
    lang === "en"
      ? "Sign in with Zhihu to save watermark-free PDF"
      : lang === "ja"
        ? "知乎ログイン後に PDF を保存できます"
        : lang === "zh-Hant"
          ? "登入後下載無浮水印 PDF"
          : "登录后下载无水印 PDF";
  const reason =
    lang === "en"
      ? "Sign in with Zhihu to save watermark-free PDF plans and cloud-sync your home."
      : lang === "ja"
        ? "知乎アカウントでログインすると透かしなし PDF の保存とクラウド同期が利用できます。"
        : lang === "zh-Hant"
          ? "免費登入即可儲存無浮水印 PDF 方案並雲端同步目前房屋。"
          : "免费登录即可保存无水印 PDF 方案并云端同步当前房屋。";
  return (
    <button
      type="button"
      className={
        lockedGuestShare
          ? "btn-pill ghost small ex-share-locked-btn no-print"
          : "btn small-btn primary no-print"
      }
      data-testid="export-print-btn"
      data-share-locked={lockedGuestShare ? "true" : undefined}
      title={lockedGuestShare ? lockedTip : undefined}
      onClick={() => {
        if (requireLogin) {
          void requireAuth({
            actionLabel: label,
            reason,
            onAuthed: () => window.print(),
          });
          return;
        }
        window.print();
      }}
    >
      {lockedGuestShare ? `🔒 ${label}` : label}
    </button>
  );
}

/** 复制/生成/撤销只读分享链接：owner 模式下点击才按需登录并签发 /s/<token>，已签发时提供撤销重置按钮 */
export function ShareButton({
  url,
  designId,
  initialSharePath,
  label,
  done,
  revokeLabel = "撤销分享链接",
  revokedLabel = "旧链接已失效 ✓",
}: {
  url?: string;
  designId?: string;
  initialSharePath?: string | null;
  label: string;
  done: string;
  revokeLabel?: string;
  revokedLabel?: string;
}) {
  const { requireAuth, handleAuthRequired, showToast } = useAuth();
  const [ok, setOk] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sharePath, setSharePath] = useState<string | null>(initialSharePath ?? null);

  async function doCopyShare() {
    if (!designId) {
      await navigator.clipboard.writeText(url ?? location.href).catch(() => {});
      setOk(true);
      setTimeout(() => setOk(false), 1500);
      return;
    }
    setBusy(true);
    try {
      let path = sharePath;
      if (!path) {
        const res = await fetch(`/api/designs/${encodeURIComponent(designId)}/share`);
        const data = await res.json().catch(() => ({}));
        if (
          handleAuthRequired(res, data, {
            actionLabel: label,
            onAuthed: () => {
              void doCopyShare();
            },
          })
        ) {
          return;
        }
        if (!res.ok || typeof data.path !== "string") return;
        path = data.path;
        setSharePath(path);
      }
      await navigator.clipboard.writeText(`${location.origin}${path}`).catch(() => {});
      setOk(true);
      setTimeout(() => setOk(false), 1500);
    } finally {
      setBusy(false);
    }
  }

  async function doRevokeShare() {
    if (!designId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/designs/${encodeURIComponent(designId)}/share`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (
        handleAuthRequired(res, data, {
          actionLabel: revokeLabel,
          onAuthed: () => {
            void doRevokeShare();
          },
        })
      ) {
        return;
      }
      if (!res.ok) return;
      if (typeof data.path === "string") {
        setSharePath(data.path);
      }
      setRevoked(true);
      showToast("旧分享链接已失效，已为你重置新的只读分享链接。");
      setTimeout(() => setRevoked(false), 2000);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="ex-share-group no-print">
      <button
        type="button"
        className="btn small-btn no-print"
        disabled={busy}
        data-testid="copy-share-btn"
        onClick={() => {
          if (designId) {
            void requireAuth({
              actionLabel: label,
              reason: "免费登录即可生成可随时撤销的专属只读分享链接发给家人。",
              onAuthed: () => doCopyShare(),
            });
          } else {
            void doCopyShare();
          }
        }}
      >
        {ok ? done : label}
      </button>
      {designId && sharePath && (
        <button
          type="button"
          className="btn small-btn ghost no-print"
          disabled={busy}
          data-testid="revoke-share-btn"
          title="使当前分享链接立即失效并生成新链接"
          onClick={() =>
            void requireAuth({
              actionLabel: revokeLabel,
              reason: "请登录后重置/撤销分享链接。",
              onAuthed: () => doRevokeShare(),
            })
          }
        >
          {revoked ? revokedLabel : revokeLabel}
        </button>
      )}
    </span>
  );
}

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

export type PlanExportButtonsProps = {
  fp: Floorplan & { wallClues?: WallClue[]; scaleProvenance?: ScaleProvenance; levels?: LevelsSettings };
  lang: Lang;
  units: Units;
  dxfLabel: string;
  pdfLabel: string;
  busyLabel?: string;
  title?: string;
  filenameBase?: string;
  placements?: Placement[];
  catalogItems?: CatalogItem[];
  electrical?: ElectricalPlan;
  plumbing?: PlumbingPlan;
  heating?: HeatingPlan | null; // Stage 7
  tiling?: TilingSettings; // Stage 7
  cabinets?: CabinetSettings; // Stage 7
  ceilingWall?: CeilingWallSettings; // Stage 5 + 7 synergy
  openings?: OpeningsSettings; // Item #170
  surfaceFinishes?: SurfaceFinishesState; // Item #170
  finishes?: Finishes; // Item #170
  renovation?: RenovationSettings; // Stage 11: Sheet 01 Red/Blue demolition & structural overlay
  themeMeta?: ThemeMetadata; // Stage 7
  market?: string; // Stage 7
  ceilingH?: number; // Stage 7
  packPdfLabel?: string; // Stage 7
  packDxfLabel?: string; // Stage 7
  northDeg?: number;
  menuLabel?: string;
  requireLogin?: boolean;
  shareMode?: boolean;
};

/**
 * Pure client-side CAD DXF, Annotated Takeoff PDF & 6-Sheet Construction Pack download buttons (zero server/WASM dependency).
 */
export function ExportPlanButtons({
  fp,
  lang,
  units,
  dxfLabel,
  pdfLabel,
  busyLabel = "…",
  title,
  filenameBase = "kanshan-floorplan",
  placements,
  catalogItems,
  electrical,
  plumbing,
  heating,
  tiling,
  cabinets,
  ceilingWall,
  openings,
  surfaceFinishes,
  finishes,
  renovation,
  themeMeta,
  market,
  ceilingH,
  packPdfLabel,
  packDxfLabel,
  northDeg,
  menuLabel,
  requireLogin = false,
  shareMode = false,
}: PlanExportButtonsProps) {
  const { user, requireAuth } = useAuth();
  const [busy, setBusy] = useState<"dxf" | "pdf" | "pack-pdf" | "pack-dxf" | "elev-pdf" | null>(null);
  const lockedGuestShare = shareMode && requireLogin && !user;
  const lockedTip =
    lang === "en"
      ? "Sign in with Zhihu to download 6-sheet CAD drawings"
      : lang === "ja"
        ? "知乎ログイン後に施工図・CADをダウンロードできます"
        : lang === "zh-Hant"
          ? "登入後下載施工圖與 CAD 檔案"
          : "登录后下载施工图与 CAD 文件";
  const exportReason =
    lang === "en"
      ? "Sign in with Zhihu to export watermark-free 6-sheet construction drawings and CAD DXF files."
      : lang === "ja"
        ? "知乎アカウントでログインすると6面施工図やCAD DXFファイルを書き出せます。"
        : lang === "zh-Hant"
          ? "免費登入即可匯出無浮水印 6 聯施工圖 / CAD DXF 檔案並雲端儲存方案。"
          : "免费登录即可导出无水印 6 联施工图 / CAD DXF 文件并云端保存方案。";
  const guardExport = (actionLabel: string, run: () => void | Promise<void>) => {
    if (!requireLogin) {
      void run();
      return;
    }
    void requireAuth({
      actionLabel,
      reason: exportReason,
      onAuthed: () => run(),
    });
  };
  const lookup = catalogItems?.length
    ? (() => {
        const map = new Map(catalogItems.map((c) => [c.id, c]));
        return (id: string) => map.get(id);
      })()
    : undefined;

  const safeBase = filenameBase.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 48) || "kanshan-floorplan";

  function downloadDxf() {
    setBusy("dxf");
    try {
      const content = exportPlanToDxf(fp, {
        lang,
        units,
        title,
        placements,
        lookup,
        wallClues: fp.wallClues,
        electrical,
        plumbing,
        heating,
        levels: fp.levels,
      });
      triggerDownload(new Blob([content], { type: "application/dxf;charset=utf-8" }), `${safeBase}.dxf`);
    } finally {
      setBusy(null);
    }
  }

  async function downloadPdf() {
    setBusy("pdf");
    try {
      const bytes = await exportMarkedPdf(fp, {
        lang,
        units,
        title,
        placements,
        lookup,
        wallClues: fp.wallClues,
        electrical,
        plumbing,
        provenance: fp.scaleProvenance,
        northDeg,
      });
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      triggerDownload(new Blob([copy], { type: "application/pdf" }), `${safeBase}-annotated.pdf`);
    } finally {
      setBusy(null);
    }
  }

  // Stage 7: 6-Sheet Construction Drawing Pack (PDF + Layered DXF)
  async function downloadPackPdf() {
    setBusy("pack-pdf");
    try {
      const bytes = await exportConstructionPackPdf({
        fp,
        projectName: title,
        market,
        lang,
        units,
        placements,
        lookup,
        tiling,
        cabinets,
        ceilingWall,
        openings,
        surfaceFinishes,
        finishes,
        renovation,
        themeMeta,
        electrical,
        plumbing,
        heating,
        levels: fp.levels,
        ceilingH,
        northDeg,
      });
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      triggerDownload(new Blob([copy], { type: "application/pdf" }), `${safeBase}-6sheet-pack.pdf`);
    } finally {
      setBusy(null);
    }
  }

  async function downloadElevationsPdf() {
    setBusy("elev-pdf");
    try {
      const bytes = await exportRoomElevationsPdf({
        fp,
        projectName: title,
        market,
        lang,
        units,
        placements,
        lookup,
        tiling,
        cabinets,
        ceilingWall,
        openings,
        surfaceFinishes,
        finishes,
        renovation,
        themeMeta,
        electrical,
        plumbing,
        heating,
        levels: fp.levels,
        ceilingH,
        northDeg,
      });
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      triggerDownload(new Blob([copy], { type: "application/pdf" }), `${safeBase}-4way-elevations.pdf`);
    } finally {
      setBusy(null);
    }
  }

  function downloadPackDxf() {
    setBusy("pack-dxf");
    try {
      const content = exportConstructionPackDxf({
        fp,
        projectName: title,
        market,
        lang,
        units,
        placements,
        lookup,
        tiling,
        cabinets,
        ceilingWall,
        openings,
        surfaceFinishes,
        finishes,
        renovation,
        themeMeta,
        electrical,
        plumbing,
        heating,
        levels: fp.levels,
        ceilingH,
        northDeg,
      });
      triggerDownload(new Blob([content], { type: "application/dxf;charset=utf-8" }), `${safeBase}-6sheet-pack.dxf`);
    } finally {
      setBusy(null);
    }
  }

  if (menuLabel) {
    return (
      <details className="ex-menu no-print">
        <summary
          className={`btn-pill ghost small${lockedGuestShare ? " ex-share-locked-btn" : ""}`}
          data-testid="export-cad-menu"
          data-share-locked={lockedGuestShare ? "true" : undefined}
          title={lockedGuestShare ? lockedTip : undefined}
        >
          {busy ? busyLabel : `${lockedGuestShare ? "🔒 " : ""}${menuLabel} ▾`}
        </summary>
        <div className="ex-menu-pop">
          {packPdfLabel && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => guardExport(packPdfLabel, downloadPackPdf)}
              data-testid="export-pack-pdf"
            >
              {busy === "pack-pdf" ? busyLabel : packPdfLabel}
            </button>
          )}
          {packDxfLabel && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => guardExport(packDxfLabel, downloadPackDxf)}
              data-testid="export-pack-dxf"
            >
              {busy === "pack-dxf" ? busyLabel : packDxfLabel}
            </button>
          )}
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => guardExport(lang === "en" ? "4-Way Elevations (PDF)" : "分房间四向立面图 (PDF)", downloadElevationsPdf)}
            data-testid="export-elevations-pdf"
          >
            {busy === "elev-pdf" ? busyLabel : lang === "en" ? "4-Way Elevations (PDF)" : "分房间四向立面图 (PDF)"}
          </button>
          <button type="button" disabled={busy !== null} onClick={() => guardExport(pdfLabel, downloadPdf)}>
            {busy === "pdf" ? busyLabel : pdfLabel}
          </button>
          <button type="button" disabled={busy !== null} onClick={() => guardExport(dxfLabel, downloadDxf)}>
            {busy === "dxf" ? busyLabel : dxfLabel}
          </button>
        </div>
      </details>
    );
  }

  return (
    <>
      <button type="button" className="btn small-btn no-print" disabled={busy !== null} onClick={() => guardExport(dxfLabel, downloadDxf)}>
        {busy === "dxf" ? busyLabel : dxfLabel}
      </button>
      <button type="button" className="btn small-btn no-print" disabled={busy !== null} onClick={() => guardExport(pdfLabel, downloadPdf)}>
        {busy === "pdf" ? busyLabel : pdfLabel}
      </button>
      {packPdfLabel && (
        <button
          type="button"
          className="btn small-btn no-print"
          disabled={busy !== null}
          onClick={() => guardExport(packPdfLabel, downloadPackPdf)}
          data-testid="export-pack-pdf"
        >
          {busy === "pack-pdf" ? busyLabel : packPdfLabel}
        </button>
      )}
      {packDxfLabel && (
        <button
          type="button"
          className="btn small-btn no-print"
          disabled={busy !== null}
          onClick={() => guardExport(packDxfLabel, downloadPackDxf)}
          data-testid="export-pack-dxf"
        >
          {busy === "pack-dxf" ? busyLabel : packDxfLabel}
        </button>
      )}
    </>
  );
}
