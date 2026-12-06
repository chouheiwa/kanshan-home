"use client";

// Stage 10: Pure Web/AI Render & Video Studio workspace inside 效果图.
// 3 clean tabs: AI 10 秒快渲 | 毛坯照一键翻新 | 漫游与水电视频 — 100% self-contained, zero external render binaries.
import { useState } from "react";
import type { CameraBookmark } from "@/lib/home/cameraPresets";
import type { CatalogItem, Design, Floorplan, Lang } from "@/lib/home/types";
import { AiRenderPanel } from "./AiRenderPanel";
import { T } from "./i18n";
import { VideoExportPanel } from "./VideoExportPanel";

type RenderSubTab = "ai_fast" | "virtual_staging" | "video_export";

export function RenderPanel(props: {
  designId: string;
  version: string;
  fp: Floorplan;
  roomId: string;
  setRoomId: (id: string) => void;
  lang: Lang;
  t: (k: keyof typeof T) => string;
  panorama: boolean;
  onClose: () => void;
  design?: Design;
  catalog?: Map<string, CatalogItem>;
  locked?: boolean;
  initialCaptureDataUrl?: string | null;
  onCaptureRoom3D?: (
    roomId?: string,
    opts?: { width?: number; height?: number; customCamera?: { pos: [number, number, number]; target: [number, number, number]; fov?: number } },
  ) => string | null;
  onBlockedAction?: (actionLabel: string) => void;
  initialSubTab?: RenderSubTab;
  bookmarks?: CameraBookmark[];
  onSaveCurrentBookmark?: () => void;
  onGenerateRecommendedBookmarks?: () => void;
  onDeleteBookmark?: (id: string) => void;
  onFocusBookmark?: (bm: CameraBookmark) => void;
  onPreviewTrajectory3D?: (bookmarks: CameraBookmark[], secPerSegment: number) => void;
}) {
  const {
    fp,
    roomId,
    t,
    design,
    catalog,
    locked = false,
    initialCaptureDataUrl,
    onCaptureRoom3D,
    onBlockedAction,
    initialSubTab = "ai_fast",
    bookmarks,
    onSaveCurrentBookmark,
    onGenerateRecommendedBookmarks,
    onDeleteBookmark,
    onFocusBookmark,
    onPreviewTrajectory3D,
  } = props;
  const [subTab, setSubTab] = useState<RenderSubTab>(initialSubTab);

  const effectiveDesign: Design = design ?? {
    id: props.designId,
    createdAt: 0,
    market: "SG",
    lang: props.lang,
    placements: [],
    messages: [],
    notes: [],
  };
  const effectiveCatalog = catalog ?? new Map<string, CatalogItem>();

  return (
    <div className="render-panel render-studio-shell" data-testid="render-studio-panel">
      <div className="render-studio-head" data-testid="render-studio-tabs">
        <div className="render-studio-tabs" role="tablist" aria-label={t("vpRender")}>
          {(
            [
              ["ai_fast", "renderTabAiFast"],
              ["virtual_staging", "renderTabVirtualStaging"],
              ["video_export", "renderTabVideoExport"],
            ] as const
          ).map(([id, labelKey]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              className={subTab === id ? "active" : ""}
              data-testid={`render-subtab-${id}`}
              onClick={() => setSubTab(id)}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
        <button type="button" className="btn-pill ghost small render-studio-close" onClick={props.onClose}>
          {t("exitPhoto")}
        </button>
      </div>

      <div className="render-studio-body">
        {subTab === "ai_fast" && (
          <AiRenderPanel
            mode="fast_render"
            design={effectiveDesign}
            fp={fp}
            roomId={roomId}
            setRoomId={props.setRoomId}
            catalog={effectiveCatalog}
            lang={props.lang}
            t={t}
            locked={locked}
            initialCaptureDataUrl={initialCaptureDataUrl}
            onCaptureRoom3D={onCaptureRoom3D}
            onBlockedAction={onBlockedAction}
            bookmarks={bookmarks}
            onSaveCurrentBookmark={onSaveCurrentBookmark}
            onGenerateRecommendedBookmarks={onGenerateRecommendedBookmarks}
            onDeleteBookmark={onDeleteBookmark}
            onFocusBookmark={onFocusBookmark}
          />
        )}
        {subTab === "virtual_staging" && (
          <AiRenderPanel
            mode="virtual_staging"
            design={effectiveDesign}
            fp={fp}
            roomId={roomId}
            setRoomId={props.setRoomId}
            catalog={effectiveCatalog}
            lang={props.lang}
            t={t}
            locked={locked}
            onBlockedAction={onBlockedAction}
          />
        )}
        {subTab === "video_export" && (
          <VideoExportPanel
            design={effectiveDesign}
            fp={fp}
            catalog={effectiveCatalog}
            lang={props.lang}
            t={t}
            bookmarks={bookmarks}
            onPreviewTrajectory3D={onPreviewTrajectory3D}
          />
        )}
      </div>
    </div>
  );
}
