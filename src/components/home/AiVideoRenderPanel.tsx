"use client";

// Item #202: AI Room Walkthrough Video panel powered by MiniMax-H3-FL2VA-INT8-Turbo8.
// Supports instant 0.5s showcase demo playback (zero login) + authenticated live A100 generation,
// 3 camera motion modes (including FL2VA First→Last dual-camera flythrough), 5-stage live progress,
// and native HTML5 MP4 streaming player with download.
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { extractGuideFromCanvas, renderArchitecturalRoomCanvas } from "@/lib/home/aiRender";
import {
  DEFAULT_VIDEO_DURATION_SEC,
  getVideoStageLabel,
  getVideoStageProgressFallback,
  getVideoStageStepIndex,
  SHOWCASE_DEMO_POSTER_URL,
  VIDEO_MOTION_PRESET_INFO,
  VIDEO_MOTION_PRESETS,
  VIDEO_PROGRESS_STEPS,
  type VideoGenerationResult,
  type VideoMotionPreset,
  type VideoTaskStage,
} from "@/lib/home/aiVideoRenderTypes";
import type { CameraBookmark } from "@/lib/home/cameraPresets";
import type { CatalogItem, Design, Floorplan, Lang } from "@/lib/home/types";
import { T } from "./i18n";

export function AiVideoRenderPanel(props: {
  design: Design;
  fp: Floorplan;
  roomId: string;
  setRoomId: (id: string) => void;
  catalog: Map<string, CatalogItem>;
  lang: Lang;
  t: (k: keyof typeof T) => string;
  isDemoHome: boolean;
  initialCaptureDataUrl?: string | null;
  latestAiImageDataUrl?: string | null;
  onCaptureRoom3D?: (
    roomId?: string,
    opts?: { width?: number; height?: number; customCamera?: { pos: [number, number, number]; target: [number, number, number]; fov?: number } },
  ) => string | null;
  bookmarks?: CameraBookmark[];
  onFocusBookmark?: (bm: CameraBookmark) => void;
}) {
  const {
    design,
    fp,
    roomId,
    setRoomId,
    catalog,
    lang,
    t,
    isDemoHome,
    initialCaptureDataUrl,
    latestAiImageDataUrl,
    onCaptureRoom3D,
    bookmarks = [],
    onFocusBookmark,
  } = props;

  const { handleAuthRequired } = useAuth();

  const [motionPreset, setMotionPreset] = useState<VideoMotionPreset>("push_in");
  const [customPrompt, setCustomPrompt] = useState("");
  const [startFrameUrl, setStartFrameUrl] = useState<string>("");
  const [startFrameSource, setStartFrameSource] = useState<"h3_image" | "3d_live" | "2d_fallback">("3d_live");
  const [lastFrameUrl, setLastFrameUrl] = useState<string>("");
  const [lastFrameLabel, setLastFrameLabel] = useState<string>("");
  const [activeCameraKey, setActiveCameraKey] = useState<string>(roomId || "living");

  const [videoResult, setVideoResult] = useState<VideoGenerationResult | null>(null);
  const [generating, setGenerating] = useState(false);
  const [stage, setStage] = useState<VideoTaskStage>("queued");
  const [progress, setProgress] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [muted, setMuted] = useState(false);
  const [err, setErr] = useState("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);
  const startedAtRef = useRef<number>(0);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopPolling();
    };
  }, [stopPolling]);

  const captureFrameForRoom = useCallback(
    (
      targetRoomId: string,
      customCamera?: { pos: [number, number, number]; target: [number, number, number]; fov?: number },
    ): { url: string; source: "3d_live" | "2d_fallback" } => {
      const live = onCaptureRoom3D?.(targetRoomId, { width: 1280, height: 768, customCamera }) ?? null;
      if (live) return { url: live, source: "3d_live" };
      const canvas = renderArchitecturalRoomCanvas(fp, design, targetRoomId, catalog, 1280, 768);
      return { url: extractGuideFromCanvas(canvas).beforeDataUrl, source: "2d_fallback" };
    },
    [onCaptureRoom3D, fp, design, catalog],
  );

  // Seed starting frame: prefer latest MiniMax-H3-Image photoreal render, else live 3D room capture
  useEffect(() => {
    setActiveCameraKey(roomId || "living");
    if (latestAiImageDataUrl) {
      setStartFrameUrl(latestAiImageDataUrl);
      setStartFrameSource("h3_image");
      return;
    }
    if (initialCaptureDataUrl && !startFrameUrl) {
      setStartFrameUrl(initialCaptureDataUrl);
      setStartFrameSource("3d_live");
      return;
    }
    const captured = captureFrameForRoom(roomId);
    setStartFrameUrl(captured.url);
    setStartFrameSource(captured.source);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, latestAiImageDataUrl]);

  // Instant 0.5s showcase demo playback for public demo showroom (no login required)
  const loadShowcaseDemoVideo = useCallback(async () => {
    stopPolling();
    setGenerating(false);
    setErr("");
    try {
      const res = await fetch("/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          showcaseDemo: true,
          designId: design.id,
          cameraKey: roomId || "living",
          motionPreset: "push_in",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as VideoGenerationResult & { error?: string };
      if (!mountedRef.current) return;
      if (!res.ok || !data.videoUrl) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setVideoResult(data);
      setStage("done");
      setProgress(100);
    } catch (ex) {
      if (mountedRef.current) setErr((ex as Error).message);
    }
  }, [design.id, roomId, stopPolling]);

  // Auto-load real MiniMax-H3 showcase video immediately on official demo showroom
  useEffect(() => {
    if (isDemoHome && !videoResult && !generating) {
      void loadShowcaseDemoVideo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoHome]);

  const pollVideoTask = useCallback(
    (taskId: string) => {
      const step = async () => {
        if (!mountedRef.current) return;
        try {
          const res = await fetch(`/api/render/video/${encodeURIComponent(taskId)}`, {
            method: "GET",
            cache: "no-store",
          });
          const data = (await res.json().catch(() => ({}))) as VideoGenerationResult & { error?: string };
          if (!mountedRef.current) return;

          if (!res.ok) {
            stopPolling();
            setGenerating(false);
            setStage("failed");
            setErr(data.error || `HTTP ${res.status}`);
            return;
          }

          if (typeof data.elapsedSec === "number" && data.elapsedSec >= 0) {
            setElapsedSec(Math.round(data.elapsedSec));
          }
          if (data.stage) {
            setStage(data.stage);
          }
          setProgress(
            typeof data.progress === "number"
              ? data.progress
              : getVideoStageProgressFallback(data.stage, data.status),
          );

          if (data.status === "succeeded" && data.videoUrl) {
            stopPolling();
            setGenerating(false);
            setVideoResult(data);
            setStage("done");
            setProgress(100);
            return;
          }

          if (data.status === "failed") {
            stopPolling();
            setGenerating(false);
            setStage("failed");
            setErr(data.error || getVideoStageLabel("failed", lang));
            return;
          }

          pollTimerRef.current = setTimeout(() => {
            void step();
          }, 2500);
        } catch (ex) {
          if (!mountedRef.current) return;
          stopPolling();
          setGenerating(false);
          setStage("failed");
          setErr((ex as Error).message);
        }
      };

      pollTimerRef.current = setTimeout(() => {
        void step();
      }, 1500);
    },
    [lang, stopPolling],
  );

  const runLiveGeneration = useCallback(
    async (opts?: { forceRegenerate?: boolean }) => {
      if (generating) return;
      stopPolling();
      setErr("");

      let activeImage = startFrameUrl;
      if (!activeImage) {
        const cap = captureFrameForRoom(roomId);
        activeImage = cap.url;
        setStartFrameUrl(cap.url);
        setStartFrameSource(cap.source);
      }

      const roomObj = fp.rooms.find((r) => r.id === roomId);
      setGenerating(true);
      setStage("queued");
      setProgress(4);
      setElapsedSec(0);
      startedAtRef.current = Date.now();

      tickTimerRef.current = setInterval(() => {
        if (!mountedRef.current) return;
        setElapsedSec(Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000)));
      }, 1000);

      try {
        const res = await fetch("/api/render/video", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            designId: design.id,
            cameraKey: activeCameraKey || roomId || "living",
            roomName: roomObj?.name.en ?? roomObj?.kind ?? "living room",
            motionPreset,
            duration: DEFAULT_VIDEO_DURATION_SEC,
            ratio: "16:9",
            prompt: customPrompt.trim() || undefined,
            image: activeImage,
            lastFrame: motionPreset === "first_last_flythrough" && lastFrameUrl ? lastFrameUrl : undefined,
            forceRegenerate: Boolean(opts?.forceRegenerate),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as VideoGenerationResult & { error?: string; code?: string };
        if (!mountedRef.current) return;

        if (
          handleAuthRequired(res, data as Record<string, unknown>, {
            actionLabel: t("aiVideoGenerateBtn"),
            onAuthed: () => {
              void runLiveGeneration(opts);
            },
          })
        ) {
          stopPolling();
          setGenerating(false);
          return;
        }

        if (!res.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }

        if (data.status === "succeeded" && data.videoUrl) {
          stopPolling();
          setGenerating(false);
          setVideoResult(data);
          setStage("done");
          setProgress(100);
          return;
        }

        if (data.taskId) {
          setStage(data.stage || "queued");
          setProgress(data.progress || 6);
          pollVideoTask(data.taskId);
          return;
        }

        throw new Error(data.error || "Invalid video task response.");
      } catch (ex) {
        stopPolling();
        if (mountedRef.current) {
          setGenerating(false);
          setStage("failed");
          setErr((ex as Error).message);
        }
      }
    },
    [
      generating,
      stopPolling,
      startFrameUrl,
      captureFrameForRoom,
      roomId,
      fp.rooms,
      design.id,
      activeCameraKey,
      motionPreset,
      customPrompt,
      lastFrameUrl,
      handleAuthRequired,
      t,
      pollVideoTask,
    ],
  );

  const handleCaptureEndFrameForRoom = (targetRoomId: string, label: string) => {
    const cap = captureFrameForRoom(targetRoomId);
    setLastFrameUrl(cap.url);
    setLastFrameLabel(label);
    setActiveCameraKey(`${roomId}->${targetRoomId}`);
  };

  const handleCaptureEndFrameForBookmark = (bm: CameraBookmark) => {
    onFocusBookmark?.(bm);
    const targetRoomId = bm.roomId && fp.rooms.some((r) => r.id === bm.roomId) ? bm.roomId : roomId;
    const cap = captureFrameForRoom(targetRoomId, { pos: bm.pos, target: bm.target, fov: bm.fov });
    setLastFrameUrl(cap.url);
    setLastFrameLabel(bm.name);
    setActiveCameraKey(`${roomId}->bm:${bm.id}`);
  };

  const activeStepIdx = getVideoStageStepIndex(stage);
  const currentRoomObj = fp.rooms.find((r) => r.id === roomId);
  const downloadHref = videoResult?.videoUrl
    ? videoResult.videoUrl.startsWith("/api/render/video/file/")
      ? `${videoResult.videoUrl}?download=1`
      : videoResult.videoUrl
    : "";

  const isDualFrameMode = motionPreset === "first_last_flythrough";

  return (
    <div className="ai-render-layout ai-video-layout" data-testid="ai-h3-video-panel">
      {/* Main Video Stage */}
      <div className="ai-render-stage ai-video-stage">
        <div className="ai-render-stage-bar">
          <div className="ai-render-stage-meta">
            <span className="chip ok ai-engine-chip" data-testid="ai-video-engine-badge">
              {t("aiRenderEngineVideoBadge")}
            </span>
            <span className="chip plain ai-video-spec-chip" data-testid="ai-video-spec-badge">
              {t("aiVideoSpecBadge")}
            </span>
            {videoResult && !generating && (
              <span className="muted tiny">
                {videoResult.showcase
                  ? `${videoResult.durationSec.toFixed(2)}s · ${videoResult.width}×${videoResult.height}`
                  : videoResult.cached
                    ? `${t("aiVideoCachedReady")} · ${videoResult.durationSec.toFixed(2)}s`
                    : `${t("aiVideoLiveReady")} · ${videoResult.durationSec.toFixed(2)}s`}
              </span>
            )}
          </div>

          <div className="ai-render-stage-actions">
            {videoResult?.videoUrl && !generating && (
              <>
                <button
                  type="button"
                  className="btn-pill ghost small"
                  data-testid="ai-video-mute-toggle"
                  onClick={() => {
                    const next = !muted;
                    setMuted(next);
                    if (videoRef.current) videoRef.current.muted = next;
                  }}
                >
                  {muted ? `🔇 ${t("aiVideoUnmuteBtn")}` : `🔊 ${t("aiVideoMuteBtn")}`}
                </button>
                <a
                  className="btn-pill primary small"
                  href={downloadHref}
                  download={`kanshan-minimax-h3-${roomId || "room"}.mp4`}
                  data-testid="ai-video-download-btn"
                >
                  ⬇ {t("aiVideoDownloadMp4Btn")}
                </a>
              </>
            )}
            {!videoResult?.videoUrl && !generating && (
              <button
                type="button"
                className="btn-pill ghost small"
                onClick={() => {
                  const cap = captureFrameForRoom(roomId);
                  setStartFrameUrl(cap.url);
                  setStartFrameSource(cap.source);
                }}
              >
                {t("aiVideoCaptureStartBtn")}
              </button>
            )}
          </div>
        </div>

        {/* Cinema Viewport */}
        <div className="ai-render-viewport ai-video-viewport">
          {generating ? (
            <div className="ai-video-progress-stage" data-testid="ai-video-progress-card">
              {startFrameUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={startFrameUrl} alt="" className="ai-video-progress-bg" aria-hidden="true" />
              )}
              <div className="ai-video-progress-overlay">
                <div className="ai-video-progress-head">
                  <span className="chip ok">{t("aiRenderEngineVideoBadge")}</span>
                  <span className="ai-video-elapsed" data-testid="ai-video-elapsed">
                    {t("aiVideoElapsedLabel")} {elapsedSec}s
                  </span>
                </div>
                <h4 className="ai-video-progress-title">{t("aiVideoGeneratingTitle")}</h4>
                <p className="ai-video-stage-text" data-testid="ai-video-stage-label">
                  {getVideoStageLabel(stage, lang)} · {progress}%
                </p>

                <div className="ai-video-progress-track" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                  <i style={{ width: `${Math.max(4, Math.min(100, progress))}%` }} />
                </div>

                <ol className="ai-video-stepper" data-testid="ai-video-stepper">
                  {VIDEO_PROGRESS_STEPS.map((stepItem, idx) => {
                    const state = idx < activeStepIdx ? "done" : idx === activeStepIdx ? "active" : "pending";
                    return (
                      <li key={stepItem.key} className={`ai-video-step ${state}`}>
                        <span className="ai-video-step-dot">{state === "done" ? "✓" : idx + 1}</span>
                        <span>{stepItem.label[lang]}</span>
                      </li>
                    );
                  })}
                </ol>

                <p className="ai-video-eta-note">{t("aiVideoEtaHint")}</p>
              </div>
            </div>
          ) : videoResult?.videoUrl && !isDualFrameMode ? (
            <div className="ai-video-player-wrap" data-testid="ai-video-player-wrap">
              <video
                ref={videoRef}
                key={videoResult.videoUrl}
                src={videoResult.videoUrl}
                poster={videoResult.posterUrl || startFrameUrl || SHOWCASE_DEMO_POSTER_URL}
                controls
                playsInline
                loop
                muted={muted}
                preload="auto"
                className="ai-video-player"
                data-testid="ai-h3-video-player"
              />
            </div>
          ) : isDualFrameMode ? (
            <div className="ai-video-dual-stage" data-testid="ai-video-dual-frame-strip">
              <figure className="ai-side-card ai-video-frame-card">
                {startFrameUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={startFrameUrl} alt={t("aiVideoStartFrameLabel")} className="ai-compare-img" draggable={false} />
                ) : (
                  <div className="ai-source-empty">{t("aiRenderNeedSource")}</div>
                )}
                <figcaption className="ai-compare-tag left">
                  1 · {t("aiVideoStartFrameLabel")} ({currentRoomObj?.name[lang] ?? roomId})
                </figcaption>
              </figure>

              <div className="ai-video-dual-arrow" aria-hidden="true">→ FL2VA →</div>

              <figure className="ai-side-card ai-video-frame-card">
                {lastFrameUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={lastFrameUrl} alt={t("aiVideoEndFrameLabel")} className="ai-compare-img" draggable={false} />
                ) : (
                  <div className="ai-video-end-empty">
                    <b>{t("aiVideoEndFrameLabel")}</b>
                    <small>{t("aiVideoPickEndRoomHint")}</small>
                  </div>
                )}
                <figcaption className="ai-compare-tag right">
                  2 · {t("aiVideoEndFrameLabel")}
                  {lastFrameLabel ? ` (${lastFrameLabel})` : ""}
                </figcaption>
              </figure>
            </div>
          ) : (
            <div className="ai-source-wrap">
              {startFrameUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={startFrameUrl} alt={t("aiVideoStartFrameLabel")} className="ai-source-img" draggable={false} />
              ) : (
                <div className="ai-source-empty">{t("aiRenderNeedSource")}</div>
              )}
              <span className="ai-compare-tag left">
                {startFrameSource === "h3_image" ? t("aiVideoSourceFromH3Image") : t("aiVideoSourceFrom3D")}
              </span>
            </div>
          )}
        </div>

        {/* Footer caption when playing showcase or generated video */}
        {videoResult?.videoUrl && !generating && (
          <div className="ai-video-caption-bar" data-testid="ai-video-caption-bar">
            <span className="ai-video-caption-text">
              {videoResult.showcase
                ? t("aiVideoShowcaseCaption")
                : `${videoResult.model} · ${videoResult.width}×${videoResult.height} · ${videoResult.fps}fps · ${videoResult.durationSec.toFixed(2)}s`}
            </span>
            {isDualFrameMode && (
              <button
                type="button"
                className="btn-pill ghost small"
                onClick={() => setMotionPreset("push_in")}
              >
                ▶ {t("aiVideoShowcaseBtn")}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Right Control Sidebar */}
      <aside className="ai-render-sidebar ai-video-sidebar">
        {/* Room Selector */}
        <div className="ai-control-block">
          <label className="ai-block-label">{t("room")}</label>
          <div className="ai-room-pills">
            {fp.rooms.map((r) => (
              <button
                key={r.id}
                type="button"
                className={r.id === roomId ? "on" : ""}
                onClick={() => setRoomId(r.id)}
              >
                {r.name[lang]}
              </button>
            ))}
          </div>
        </div>

        {/* 3 Motion Presets */}
        <div className="ai-control-block" data-testid="ai-video-motion-presets">
          <label className="ai-block-label">{t("aiVideoMotionTitle")}</label>
          <div className="ai-video-motion-list" role="radiogroup" aria-label={t("aiVideoMotionTitle")}>
            {VIDEO_MOTION_PRESETS.map((presetId) => {
              const info = VIDEO_MOTION_PRESET_INFO[presetId];
              const active = motionPreset === presetId;
              return (
                <button
                  key={presetId}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`ai-video-motion-card${active ? " active" : ""}`}
                  data-motion={presetId}
                  data-testid={`ai-video-motion-${presetId}`}
                  onClick={() => {
                    setMotionPreset(presetId);
                    if (presetId === "first_last_flythrough" && !lastFrameUrl) {
                      const secondRoom = fp.rooms.find((r) => r.id !== roomId) ?? fp.rooms[0];
                      if (secondRoom) {
                        handleCaptureEndFrameForRoom(secondRoom.id, secondRoom.name[lang]);
                      }
                    }
                  }}
                >
                  <div className="row-between">
                    <b>{info.label[lang]}</b>
                    <span className="ai-video-motion-badge">{info.badge[lang]}</span>
                  </div>
                  <small>{info.blurb[lang]}</small>
                </button>
              );
            })}
          </div>
        </div>

        {/* Dual-Camera End Frame Picker when FL2VA first_last_flythrough is active */}
        {isDualFrameMode && (
          <div className="ai-control-block ai-video-end-picker" data-testid="ai-video-last-frame-picker">
            <div className="row-between">
              <label className="ai-block-label" style={{ margin: 0 }}>
                {t("aiVideoEndFrameLabel")}
              </label>
              {lastFrameUrl && (
                <button
                  type="button"
                  className="btn-pill ghost small"
                  onClick={() => {
                    setLastFrameUrl("");
                    setLastFrameLabel("");
                  }}
                >
                  {t("aiVideoClearEndBtn")}
                </button>
              )}
            </div>
            <p className="muted tiny" style={{ margin: 0 }}>{t("aiVideoPickEndRoomHint")}</p>
            <div className="ai-room-pills">
              {fp.rooms.map((r) => (
                <button
                  key={`end-${r.id}`}
                  type="button"
                  className={lastFrameLabel === r.name[lang] ? "on" : ""}
                  data-testid={`ai-video-end-room-${r.id}`}
                  onClick={() => handleCaptureEndFrameForRoom(r.id, r.name[lang])}
                >
                  {r.name[lang]}
                </button>
              ))}
              {bookmarks.slice(0, 4).map((bm) => (
                <button
                  key={`end-bm-${bm.id}`}
                  type="button"
                  className={lastFrameLabel === bm.name ? "on" : ""}
                  onClick={() => handleCaptureEndFrameForBookmark(bm)}
                >
                  📷 {bm.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Custom Motion Direction Prompt */}
        <div className="ai-control-block">
          <label className="ai-block-label" htmlFor="ai-video-prompt">
            {t("aiVideoPromptLabel")}
          </label>
          <textarea
            id="ai-video-prompt"
            rows={2}
            maxLength={300}
            className="ai-prompt-input"
            value={customPrompt}
            disabled={generating}
            placeholder={t("aiVideoPromptPh")}
            onChange={(e) => setCustomPrompt(e.target.value)}
          />
        </div>

        {isDemoHome && (
          <div className="ai-video-demo-banner" role="status" data-testid="ai-video-demo-banner">
            {t("aiVideoDemoNote")}
          </div>
        )}

        {err && (
          <div className="chat-error" role="alert" data-testid="ai-video-error">
            {err}
          </div>
        )}

        {/* Primary Action CTA */}
        <button
          type="button"
          className="btn-pill primary ai-render-cta"
          disabled={generating}
          data-testid="ai-video-generate-btn"
          onClick={() => void runLiveGeneration({ forceRegenerate: isDemoHome })}
        >
          {generating
            ? `${getVideoStageLabel(stage, lang)} (${elapsedSec}s)`
            : isDemoHome
              ? `⚡ ${t("aiVideoRegenerateLiveBtn")}`
              : `🎬 ${t("aiVideoGenerateBtn")}`}
        </button>

        {/* Secondary Instant Showcase Button */}
        <button
          type="button"
          className="btn-pill ghost small ai-video-showcase-btn"
          disabled={generating}
          data-testid="ai-video-showcase-btn"
          onClick={() => {
            setMotionPreset("push_in");
            void loadShowcaseDemoVideo();
          }}
        >
          ▶ {t("aiVideoShowcaseBtn")}
        </button>
      </aside>
    </div>
  );
}
