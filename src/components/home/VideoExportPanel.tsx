"use client";

// Stage 10: Interactive 5-Stage MEP Growth Animation + Catmull-Rom 3D Camera Walkthrough Spline
// & Browser MediaRecorder Video Exporter (.webm / .mp4 with storyboard PNG fallback).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildMepGrowthTimeline,
  evaluateMepGrowth,
  generateWalkthroughSpline,
  recordCanvasVideo,
  renderMepGrowthFrame,
  renderWalkthroughFrame,
  sampleWalkthroughSpline,
  type VideoExportResult,
} from "@/lib/home/videoExport";
import type { CatalogItem, Design, Floorplan, Lang } from "@/lib/home/types";
import { useAuth } from "@/components/auth/AuthProvider";
import { T } from "./i18n";

type VideoMode = "mep_growth" | "walkthrough";

export function VideoExportPanel(props: {
  design: Design;
  fp: Floorplan;
  catalog: Map<string, CatalogItem>;
  lang: Lang;
  t: (k: keyof typeof T) => string;
}) {
  const { design, fp, catalog, lang, t } = props;
  const { requireAuth } = useAuth();

  const [videoMode, setVideoMode] = useState<VideoMode>("mep_growth");
  const [durationSec, setDurationSec] = useState<number>(8);
  const [progress, setProgress] = useState<number>(0.18);
  const [playing, setPlaying] = useState<boolean>(false);
  const [recording, setRecording] = useState<boolean>(false);
  const [recordPct, setRecordPct] = useState<number>(0);
  const [exportInfo, setExportInfo] = useState<{ url: string; filename: string; mode: VideoExportResult["mode"] } | null>(null);
  const [err, setErr] = useState<string>("");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);

  const mepTimeline = useMemo(
    () =>
      buildMepGrowthTimeline(fp, design, {
        lookup: (id) => catalog.get(id),
        totalDurationSec: durationSec,
        includeHeatingPreview: true,
      }),
    [fp, design, catalog, durationSec],
  );

  const walkthroughSpline = useMemo(
    () =>
      generateWalkthroughSpline(fp, {
        durationSec,
        fps: 24,
        placements: design.placements,
      }),
    [fp, durationSec, design.placements],
  );

  const drawFrame = useCallback(
    (p: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      if (videoMode === "mep_growth") {
        renderMepGrowthFrame(ctx, canvas.width, canvas.height, fp, design, mepTimeline, p, lang, catalog);
      } else {
        renderWalkthroughFrame(ctx, canvas.width, canvas.height, fp, design, walkthroughSpline, p, lang, catalog);
      }
    },
    [videoMode, fp, design, mepTimeline, walkthroughSpline, lang, catalog],
  );

  // Redraw immediately whenever progress, mode, or floorplan changes
  useEffect(() => {
    drawFrame(progress);
  }, [drawFrame, progress]);

  // Live 60fps playback loop
  useEffect(() => {
    if (!playing || recording) return;
    lastTsRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTsRef.current) / 1000);
      lastTsRef.current = now;
      setProgress((prev) => {
        const next = prev + dt / Math.max(2, durationSec);
        if (next >= 1) {
          setPlaying(false);
          return 1;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, recording, durationSec]);

  // Cleanup object URL & active recording on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (exportInfo?.url) URL.revokeObjectURL(exportInfo.url);
    };
  }, [exportInfo]);

  const togglePlay = () => {
    if (recording) return;
    if (!playing && progress >= 0.99) {
      setProgress(0);
    }
    setPlaying((v) => !v);
  };

  const doRecordExport = async () => {
    const canvas = canvasRef.current;
    if (!canvas || recording) return;
    setPlaying(false);
    setRecording(true);
    setRecordPct(0);
    setErr("");
    if (exportInfo?.url) {
      URL.revokeObjectURL(exportInfo.url);
      setExportInfo(null);
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const out = await recordCanvasVideo({
        canvas,
        durationSec: Math.min(8, durationSec),
        fps: 24,
        baseFilename: `kanshan-${videoMode === "mep_growth" ? "mep-growth" : "walkthrough"}`,
        renderAt: (p) => {
          drawFrame(p);
          setProgress(p);
        },
        onProgress: setRecordPct,
        signal: ctrl.signal,
      });

      const url = URL.createObjectURL(out.blob);
      setExportInfo({ url, filename: out.filename, mode: out.mode });

      // Trigger automatic browser download
      const a = document.createElement("a");
      a.href = url;
      a.download = out.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (ex) {
      setErr((ex as Error).message);
    } finally {
      setRecording(false);
      abortRef.current = null;
    }
  };

  const handleRecordExport = async () => {
    if (recording) return;
    await requireAuth({
      actionLabel: "导出高清漫游 / 水电生长视频",
      reason: "免费登录即可下载漫游或水电生长视频文件并云端保存方案（本地预览播放始终开放）。",
      onAuthed: () => doRecordExport(),
    });
  };

  const mepEval = evaluateMepGrowth(mepTimeline, progress);
  const currentKf = sampleWalkthroughSpline(walkthroughSpline, progress);
  const currentRoomName = currentKf
    ? fp.rooms.find((r) => r.id === currentKf.roomId)?.name[lang] ?? currentKf.roomId
    : "";

  return (
    <div className="video-export-layout" data-testid="video-export-panel">
      {/* Main Canvas Stage */}
      <div className="video-stage">
        <div className="video-stage-bar">
          <div className="video-mode-switch" role="tablist" aria-label={t("videoModeLabel")}>
            <button
              type="button"
              role="tab"
              aria-selected={videoMode === "mep_growth"}
              className={videoMode === "mep_growth" ? "active" : ""}
              data-testid="video-tab-mep"
              onClick={() => {
                setPlaying(false);
                setVideoMode("mep_growth");
              }}
            >
              {t("videoTabMepGrowth")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={videoMode === "walkthrough"}
              className={videoMode === "walkthrough" ? "active" : ""}
              data-testid="video-tab-walkthrough"
              onClick={() => {
                setPlaying(false);
                setVideoMode("walkthrough");
              }}
            >
              {t("videoTabWalkthrough")}
            </button>
          </div>

          <div className="video-stage-actions">
            <label className="video-dur-select">
              <span className="muted tiny">{t("videoDurationLabel")}</span>
              <select
                value={durationSec}
                disabled={recording}
                onChange={(e) => setDurationSec(Number(e.target.value))}
              >
                <option value={6}>6s</option>
                <option value={8}>8s</option>
                <option value={12}>12s</option>
              </select>
            </label>
          </div>
        </div>

        <div className="video-canvas-box">
          <canvas
            ref={canvasRef}
            width={920}
            height={540}
            className="video-canvas"
            data-testid="video-preview-canvas"
          />
        </div>

        {/* Interactive Timeline Player Bar */}
        <div className="video-player-bar">
          <button
            type="button"
            className="btn-pill primary small"
            disabled={recording}
            onClick={togglePlay}
            data-testid="video-play-btn"
          >
            {playing ? `❚❚ ${t("demoPause")}` : `▶ ${t("videoPlayBtn")}`}
          </button>
          <button
            type="button"
            className="btn-pill ghost small"
            disabled={recording}
            onClick={() => {
              setPlaying(false);
              setProgress(0);
            }}
          >
            ↺
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(progress * 100)}
            disabled={recording}
            aria-label={t("videoScrubberLabel")}
            data-testid="video-scrubber"
            onChange={(e) => {
              setPlaying(false);
              setProgress(Number(e.target.value) / 100);
            }}
          />
          <span className="video-time-readout" data-testid="video-progress-pct">
            {Math.round(progress * 100)}%
          </span>
        </div>
      </div>

      {/* Right Inspector & Video Recorder Sidebar */}
      <aside className="video-sidebar">
        {videoMode === "mep_growth" ? (
          <div className="ai-control-block">
            <label className="ai-block-label">{t("videoMepStagesTitle")}</label>
            <div className="mep-stage-list" data-testid="mep-growth-stages">
              {mepTimeline.stages.map((st) => {
                const isActive = mepEval.activeStage.id === st.id;
                const isDone = progress >= st.end;
                return (
                  <button
                    key={st.id}
                    type="button"
                    className={`mep-stage-item${isActive ? " active" : ""}${isDone ? " done" : ""}`}
                    data-stage={st.id}
                    onClick={() => {
                      setPlaying(false);
                      setProgress(Math.min(0.99, st.start + 0.14));
                    }}
                  >
                    <span className="mep-stage-dot" style={{ background: st.accent }} />
                    <span className="mep-stage-copy">
                      <b>{st.label[lang]}</b>
                      <small>{st.description[lang]}</small>
                    </span>
                    <em className="tiny muted">
                      {Math.round(st.start * 100)}–{Math.round(st.end * 100)}%
                    </em>
                  </button>
                );
              })}
            </div>

            <div className="video-stats-grid">
              <div>
                <small>{t("videoStatCircuits")}</small>
                <b>{mepTimeline.counts.electricalCircuits}</b>
              </div>
              <div>
                <small>{t("videoStatPipes")}</small>
                <b>{mepTimeline.counts.plumbingRuns}</b>
              </div>
              <div>
                <small>{t("videoStatHeating")}</small>
                <b>{mepTimeline.counts.heatingLoops}</b>
              </div>
              <div>
                <small>{t("videoStatFurniture")}</small>
                <b>{mepTimeline.counts.placements}</b>
              </div>
            </div>
          </div>
        ) : (
          <div className="ai-control-block">
            <label className="ai-block-label">{t("videoSplineSummaryTitle")}</label>
            <div className="video-stats-grid">
              <div>
                <small>{t("videoStatRooms")}</small>
                <b>{walkthroughSpline.roomSequence.length}</b>
              </div>
              <div>
                <small>{t("videoStatPathLen")}</small>
                <b>{walkthroughSpline.totalLengthM} m</b>
              </div>
              <div>
                <small>{t("videoStatKeyframes")}</small>
                <b>{walkthroughSpline.keyframes.length}</b>
              </div>
              <div>
                <small>{t("videoStatCurrentRoom")}</small>
                <b>{currentRoomName}</b>
              </div>
            </div>
            <p className="muted tiny" style={{ margin: "8px 0 0" }}>
              {t("videoSplineHint")}
            </p>
          </div>
        )}

        {err && (
          <div className="chat-error" role="alert">
            {err}
          </div>
        )}

        <div className="ai-control-block">
          <button
            type="button"
            className="btn-pill primary ai-render-cta"
            disabled={recording}
            onClick={() => void handleRecordExport()}
            data-testid="video-record-export-btn"
          >
            {recording ? `${t("videoRecording")} ${recordPct}%` : t("videoExportWebmBtn")}
          </button>

          {recording && (
            <div className="video-rec-progress" role="progressbar" aria-valuenow={recordPct} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${recordPct}%` }} />
            </div>
          )}

          {exportInfo && (
            <div className="video-export-done" data-testid="video-export-result">
              <span className="chip ok">
                ✓ {exportInfo.mode === "video" ? t("videoExportReady") : t("videoExportStoryboard")}
              </span>
              <a className="btn-pill ghost small" href={exportInfo.url} download={exportInfo.filename}>
                {t("downloadFile")} {exportInfo.filename}
              </a>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
