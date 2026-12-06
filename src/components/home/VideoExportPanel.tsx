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
import {
  generateDefaultTourKeyframes,
  sampleKeyframeTrajectory,
  type CameraBookmark,
} from "@/lib/home/cameraPresets";
import { roomInterior, wallSegments } from "@/lib/home/geometry";
import type { CatalogItem, Design, Floorplan, Lang } from "@/lib/home/types";
import { useAuth } from "@/components/auth/AuthProvider";
import { T } from "./i18n";

type VideoMode = "keyframe_tour" | "mep_growth" | "walkthrough";

/** Render one crisp frame of the Keyframe Camera Trajectory Walkthrough on HTML5 Canvas (30fps MediaRecorder source). */
function renderKeyframeTrajectoryFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fp: Floorplan,
  bookmarks: CameraBookmark[],
  progress01: number,
  secPerSegment: number,
  lang: Lang,
) {
  const pose = sampleKeyframeTrajectory(bookmarks, progress01, { secPerSegment });
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 0, width, height);

  const pad = 58;
  const spanX = Math.max(0.5, fp.bounds.maxX - fp.bounds.minX);
  const spanZ = Math.max(0.5, fp.bounds.maxZ - fp.bounds.minZ);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2 - 52) / spanZ);
  const ox = (width - spanX * scale) * 0.5 - fp.bounds.minX * scale;
  const oz = (height - 52 - spanZ * scale) * 0.5 - fp.bounds.minZ * scale;
  const toX = (x: number) => ox + x * scale;
  const toY = (z: number) => oz + z * scale;

  // Rooms
  for (const r of fp.rooms) {
    if (r.polygon.length < 3) continue;
    ctx.fillStyle = "#FFFFFF";
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    r.polygon.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(toX(p.x), toY(p.z));
      else ctx.lineTo(toX(p.x), toY(p.z));
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const ctr = roomInterior(r.polygon);
    ctx.fillStyle = "#475569";
    ctx.font = "600 12px -apple-system,BlinkMacSystemFont,sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(r.name[lang], toX(ctr.x), toY(ctr.z));
  }

  // Walls
  ctx.strokeStyle = "#0F172A";
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (const seg of wallSegments(fp)) {
    ctx.moveTo(toX(seg.a.x), toY(seg.a.z));
    ctx.lineTo(toX(seg.b.x), toY(seg.b.z));
  }
  ctx.stroke();

  // Smooth Catmull-Rom trajectory curve
  if (bookmarks.length >= 2) {
    ctx.strokeStyle = "#2563EB";
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    for (let i = 0; i <= 80; i++) {
      const sp = sampleKeyframeTrajectory(bookmarks, i / 80, { secPerSegment });
      if (!sp) continue;
      const sx = toX(sp.pos[0]);
      const sy = toY(sp.pos[2]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Keyframe station badges
  bookmarks.forEach((bm, idx) => {
    const bx = toX(bm.pos[0]);
    const by = toY(bm.pos[2]);
    ctx.fillStyle = "#1E293B";
    ctx.beginPath();
    ctx.arc(bx, by, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 10px ui-monospace,monospace";
    ctx.textAlign = "center";
    ctx.fillText(String(idx + 1), bx, by + 3.5);
    ctx.fillStyle = "#0F172A";
    ctx.font = "600 11px -apple-system,BlinkMacSystemFont,sans-serif";
    ctx.fillText(bm.name.slice(0, 14), bx, by - 14);
  });

  // Live animated camera frustum wedge
  if (pose) {
    const cx = toX(pose.pos[0]);
    const cy = toY(pose.pos[2]);
    const tx = toX(pose.target[0]);
    const ty = toY(pose.target[2]);
    const ang = Math.atan2(ty - cy, tx - cx);
    const coneLen = 46;
    const halfFov = ((pose.fov * 0.45) * Math.PI) / 180;
    ctx.fillStyle = "rgba(37, 99, 235, 0.24)";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, coneLen, ang - halfFov, ang + halfFov);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#2563EB";
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Bottom HUD bar
  ctx.fillStyle = "#0F172A";
  ctx.fillRect(0, height - 46, width, 46);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "600 13px -apple-system,BlinkMacSystemFont,sans-serif";
  ctx.textAlign = "left";
  const label = pose
    ? `${pose.activeLabel} · ${pose.timeSec.toFixed(1)}s / ${pose.totalDurationSec.toFixed(0)}s`
    : lang === "en"
      ? "Keyframe Camera Walkthrough"
      : "关键帧路径漫游视频";
  ctx.fillText(label, 18, height - 18);
  ctx.textAlign = "right";
  ctx.fillStyle = "#93C5FD";
  ctx.font = "600 11px ui-monospace,monospace";
  ctx.fillText(`${bookmarks.length} KEYFRAMES · CATMULL-ROM · 30FPS`, width - 18, height - 18);
}

export function VideoExportPanel(props: {
  design: Design;
  fp: Floorplan;
  catalog: Map<string, CatalogItem>;
  lang: Lang;
  t: (k: keyof typeof T) => string;
  bookmarks?: CameraBookmark[];
  initialMode?: VideoMode;
  onPreviewTrajectory3D?: (bookmarks: CameraBookmark[], secPerSegment: number) => void;
}) {
  const { design, fp, catalog, lang, t, bookmarks: propBookmarks, initialMode = "mep_growth", onPreviewTrajectory3D } = props;
  const { requireAuth } = useAuth();

  const [videoMode, setVideoMode] = useState<VideoMode>(initialMode);
  const [secPerSegment, setSecPerSegment] = useState<number>(3);
  const [customTourFrames, setCustomTourFrames] = useState<CameraBookmark[] | null>(null);
  const [durationSec, setDurationSec] = useState<number>(8);
  const [progress, setProgress] = useState<number>(0.18);
  const [playing, setPlaying] = useState<boolean>(false);
  const [recording, setRecording] = useState<boolean>(false);
  const [recordPct, setRecordPct] = useState<number>(0);
  const [exportInfo, setExportInfo] = useState<{ url: string; filename: string; mode: VideoExportResult["mode"] } | null>(null);
  const [err, setErr] = useState<string>("");

  const activeKeyframes = useMemo(() => {
    if (customTourFrames && customTourFrames.length >= 2) return customTourFrames;
    if (propBookmarks && propBookmarks.length >= 2) return propBookmarks;
    return generateDefaultTourKeyframes(fp, design.placements, lang);
  }, [customTourFrames, propBookmarks, fp, design.placements, lang]);

  const effectiveDurationSec =
    videoMode === "keyframe_tour"
      ? Math.max(2, Math.max(1, activeKeyframes.length - 1) * secPerSegment)
      : durationSec;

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
      if (videoMode === "keyframe_tour") {
        renderKeyframeTrajectoryFrame(ctx, canvas.width, canvas.height, fp, activeKeyframes, p, secPerSegment, lang);
      } else if (videoMode === "mep_growth") {
        renderMepGrowthFrame(ctx, canvas.width, canvas.height, fp, design, mepTimeline, p, lang, catalog);
      } else {
        renderWalkthroughFrame(ctx, canvas.width, canvas.height, fp, design, walkthroughSpline, p, lang, catalog);
      }
    },
    [videoMode, fp, activeKeyframes, secPerSegment, design, mepTimeline, walkthroughSpline, lang, catalog],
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
        const next = prev + dt / Math.max(2, effectiveDurationSec);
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
  }, [playing, recording, effectiveDurationSec]);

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
        durationSec: Math.min(12, effectiveDurationSec),
        fps: videoMode === "keyframe_tour" ? 30 : 24,
        baseFilename: `kanshan-${videoMode === "keyframe_tour" ? "keyframe-tour" : videoMode === "mep_growth" ? "mep-growth" : "walkthrough"}`,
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
              aria-selected={videoMode === "keyframe_tour"}
              className={videoMode === "keyframe_tour" ? "active" : ""}
              data-testid="video-tab-keyframe"
              onClick={() => {
                setPlaying(false);
                setVideoMode("keyframe_tour");
              }}
            >
              {lang === "en" ? "Keyframe Tour" : "关键帧路径漫游"}
            </button>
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
            {videoMode === "keyframe_tour" ? (
              <label className="video-dur-select">
                <span className="muted tiny">{lang === "en" ? "Per segment" : "每段时长"}</span>
                <select
                  value={secPerSegment}
                  disabled={recording}
                  data-testid="video-seg-duration-select"
                  onChange={(e) => setSecPerSegment(Number(e.target.value))}
                >
                  <option value={2}>2s</option>
                  <option value={3}>3s</option>
                  <option value={4}>4s</option>
                </select>
              </label>
            ) : (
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
            )}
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
        {videoMode === "keyframe_tour" ? (
          <div className="ai-control-block" data-testid="video-keyframe-panel">
            <div className="row-between" style={{ marginBottom: 6 }}>
              <label className="ai-block-label" style={{ margin: 0 }}>
                {lang === "en" ? "Keyframe Walkthrough Path" : "关键帧路径漫游视频"}
              </label>
              <span className="tiny muted">
                {effectiveDurationSec}s ({Math.max(1, activeKeyframes.length - 1)} × {secPerSegment}s)
              </span>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              <button
                type="button"
                className="btn-pill ghost small"
                disabled={recording}
                data-testid="video-load-default-path-btn"
                onClick={() => {
                  setCustomTourFrames(generateDefaultTourKeyframes(fp, design.placements, lang));
                  setProgress(0);
                }}
              >
                {lang === "en" ? "Load 4-Room Default Path" : "载入默认 4 机位路径"}
              </button>
              {onPreviewTrajectory3D && (
                <button
                  type="button"
                  className="btn-pill ghost small"
                  disabled={recording}
                  data-testid="video-preview-3d-path-btn"
                  onClick={() => onPreviewTrajectory3D(activeKeyframes, secPerSegment)}
                >
                  🎬 {lang === "en" ? "Fly in 3D Stage" : "在 3D 画布预览轨迹"}
                </button>
              )}
            </div>
            <div className="mep-stage-list">
              {activeKeyframes.map((bm, i) => (
                <button
                  key={bm.id}
                  type="button"
                  className="mep-stage-item"
                  onClick={() => {
                    setPlaying(false);
                    setProgress(activeKeyframes.length > 1 ? i / (activeKeyframes.length - 1) : 0);
                  }}
                >
                  <span className="mep-stage-dot" style={{ background: "#2563EB" }} />
                  <span className="mep-stage-copy">
                    <b>{i + 1}. {bm.name}</b>
                    <small>FOV {bm.fov ?? 56}° · y={bm.pos[1].toFixed(2)}m</small>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : videoMode === "mep_growth" ? (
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
