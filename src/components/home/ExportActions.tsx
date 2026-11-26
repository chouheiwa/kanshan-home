"use client";

import { useState } from "react";
import { exportPlanToDxf } from "@/lib/home/plan2d/dxfExport";
import { exportConstructionPackDxf, exportConstructionPackPdf } from "@/lib/home/plan2d/sheetPack"; // Stage 7
import { exportMarkedPdf } from "@/lib/home/takeoff/markedPdf";
import type { ScaleProvenance } from "@/lib/home/takeoff/scale";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import type { HeatingPlan } from "@/lib/home/heating/types"; // Stage 7
import type { LevelsSettings } from "@/lib/home/levels/types";
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import type { CabinetSettings } from "@/lib/home/cabinet/types"; // Stage 7
import type { CeilingWallSettings } from "@/lib/home/ceilingWall/types"; // Stage 5 + 7 synergy
import type { RenovationSettings } from "@/lib/home/renovation/types"; // Stage 11
import type { ThemeMetadata } from "@/lib/home/themes/types"; // Stage 7
import type { TilingSettings } from "@/lib/home/tiling/types"; // Stage 7
import type { CatalogItem, Floorplan, Lang, Placement, Units, WallClue } from "@/lib/home/types";

export function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="btn small-btn no-print"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setOk(true);
          setTimeout(() => setOk(false), 1500);
        } catch {}
      }}
    >
      {ok ? done : label}
    </button>
  );
}

export function PrintButton({ label }: { label: string }) {
  return (
    <button className="btn small-btn primary no-print" onClick={() => window.print()}>
      {label}
    </button>
  );
}

/** 复制分享链接：业主页传入只读链接（/s/<token>），不要直接复制地址栏（里面是方案 id） */
export function ShareButton({ url, label, done }: { url?: string; label: string; done: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="btn small-btn no-print"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url ?? location.href);
          setOk(true);
          setTimeout(() => setOk(false), 1500);
        } catch {}
      }}
    >
      {ok ? done : label}
    </button>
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
  renovation?: RenovationSettings; // Stage 11: Sheet 01 Red/Blue demolition & structural overlay
  themeMeta?: ThemeMetadata; // Stage 7
  market?: string; // Stage 7
  ceilingH?: number; // Stage 7
  packPdfLabel?: string; // Stage 7
  packDxfLabel?: string; // Stage 7
  northDeg?: number;
  menuLabel?: string;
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
  renovation,
  themeMeta,
  market,
  ceilingH,
  packPdfLabel,
  packDxfLabel,
  northDeg,
  menuLabel,
}: PlanExportButtonsProps) {
  const [busy, setBusy] = useState<"dxf" | "pdf" | "pack-pdf" | "pack-dxf" | null>(null);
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
        <summary className="btn-pill ghost small" data-testid="export-cad-menu">
          {busy ? busyLabel : `${menuLabel} ▾`}
        </summary>
        <div className="ex-menu-pop">
          {packPdfLabel && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void downloadPackPdf()}
              data-testid="export-pack-pdf"
            >
              {busy === "pack-pdf" ? busyLabel : packPdfLabel}
            </button>
          )}
          {packDxfLabel && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={downloadPackDxf}
              data-testid="export-pack-dxf"
            >
              {busy === "pack-dxf" ? busyLabel : packDxfLabel}
            </button>
          )}
          <button type="button" disabled={busy !== null} onClick={() => void downloadPdf()}>
            {busy === "pdf" ? busyLabel : pdfLabel}
          </button>
          <button type="button" disabled={busy !== null} onClick={downloadDxf}>
            {busy === "dxf" ? busyLabel : dxfLabel}
          </button>
        </div>
      </details>
    );
  }

  return (
    <>
      <button type="button" className="btn small-btn no-print" disabled={busy !== null} onClick={downloadDxf}>
        {busy === "dxf" ? busyLabel : dxfLabel}
      </button>
      <button type="button" className="btn small-btn no-print" disabled={busy !== null} onClick={() => void downloadPdf()}>
        {busy === "pdf" ? busyLabel : pdfLabel}
      </button>
      {packPdfLabel && (
        <button
          type="button"
          className="btn small-btn no-print"
          disabled={busy !== null}
          onClick={() => void downloadPackPdf()}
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
          onClick={downloadPackDxf}
          data-testid="export-pack-dxf"
        >
          {busy === "pack-dxf" ? busyLabel : packDxfLabel}
        </button>
      )}
    </>
  );
}
