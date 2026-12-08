"use client";

// Item #202 + Item #206: Whole-House Multi-Room & Single-Room AI Walkthrough Video Panel
// powered by MiniMax-H3-FL2VA-INT8-Turbo8.
// - Default Mode: Whole-House Multi-Room Walkthrough (`whole_house`) with automatic unobstructed 3D
//   multi-room Start/End camera capture, interactive room selector & ordering, Standard/Cinema quality toggle,
//   live per-room progress, and 4-language Interactive Room Chapter Video Player.
// - Secondary Mode: Single-Room 5s Quick Walkthrough (`single_room`) with 3 motion presets incl. FL2VA First→Last.
// - Zero-login instant showcase playback (`showcase: true`); strict 401 auth enforcement for live GPU generation.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { resolvePublicAssetUrl } from "@/lib/home/assetUrl";
import { extractGuideFromCanvas, renderArchitecturalRoomCanvas } from "@/lib/home/aiRender";
import {
  DEFAULT_VIDEO_CHAIN_MODE,
  DEFAULT_VIDEO_DURATION_SEC,
  DEFAULT_WHOLE_HOUSE_CLIP_DURATION_SEC,
  DEFAULT_WHOLE_HOUSE_TRANSITION_SEC,
  getVideoStageLabel,
  getVideoStageProgressFallback,
  getVideoStageStepIndex,
  SHOWCASE_DEMO_POSTER_URL,
  VIDEO_MOTION_PRESET_INFO,
  VIDEO_MOTION_PRESETS,
  VIDEO_PROGRESS_STEPS,
  WHOLE_HOUSE_PROGRESS_STEPS,
  type VideoGenerationMode,
  type VideoGenerationResult,
  type VideoMotionPreset,
  type VideoTaskStage,
  type WholeHouseTourRoomInput,
} from "@/lib/home/aiVideoRenderTypes";
import type { CameraBookmark } from "@/lib/home/cameraPresets";
import {
  estimateWholeHouseDurationSec,
  planWholeHouseTour,
  WHOLE_HOUSE_MAX_ROOMS,
  WHOLE_HOUSE_MIN_ROOMS,
  type WholeHouseTourRoomPlan,
} from "@/lib/home/wholeHouseTourPlanner";
import type { CatalogItem, Design, Floorplan, Lang, Placement } from "@/lib/home/types";
import { T } from "./i18n";
import { RoomChapterVideoPlayer } from "./RoomChapterVideoPlayer";
import type { WholeHouseTourCaptureFn } from "./Scene3D";

function formatEstimatedTourSummary(roomCount: number, estSec: number, lang: Lang): string {
  const sec = Math.round(estSec);
  switch (lang) {
    case "en":
      return `${roomCount} room${roomCount === 1 ? "" : "s"} · ~${sec}s`;
    case "ja":
      return `${roomCount} 空間 · 約 ${sec} 秒`;
    case "zh-Hant":
      return `${roomCount} 個空間 · 約 ${sec} 秒`;
    default:
      return `${roomCount} 个空间 · 约 ${sec} 秒`;
  }
}

function formatCapturingProgress(index: number, total: number, roomName: string, lang: Lang): string {
  const cur = Math.min(total, index + 1);
  switch (lang) {
    case "en":
      return `Auto-capturing 3D room view (${cur}/${total}: ${roomName})…`;
    case "ja":
      return `3D空間視点を自動撮影中 (${cur}/${total}：${roomName})…`;
    case "zh-Hant":
      return `正在自動採集 3D 房間視角 (${cur}/${total}：${roomName})…`;
    default:
      return `正在自动采集 3D 房间视角 (${cur}/${total}：${roomName})…`;
  }
}

function formatLiveRoomStageText(opts: {
  stage: VideoTaskStage;
  progress: number;
  mode: VideoGenerationMode;
  currentRoomIndex?: number;
  totalRooms?: number;
  currentRoomName?: string;
  lang: Lang;
}): string {
  const { stage, progress, mode, currentRoomIndex, totalRooms, currentRoomName, lang } = opts;
  if (mode === "whole_house" && stage === "rendering_room" && totalRooms && totalRooms > 0) {
    const cur = Math.min(totalRooms, (currentRoomIndex ?? 0) + 1);
    const name = currentRoomName || "";
    switch (lang) {
      case "en":
        return `MiniMax-H3 rendering room ${cur}/${totalRooms}${name ? `: ${name}` : ""} (${progress}%)…`;
      case "ja":
        return `MiniMax-H3 第 ${cur}/${totalRooms} 空間を描画中${name ? `：${name}` : ""} (${progress}%)…`;
      case "zh-Hant":
        return `MiniMax-H3 正在渲染第 ${cur}/${totalRooms} 空間${name ? `：${name}` : ""} (${progress}%)…`;
      default:
        return `MiniMax-H3 正在渲染第 ${cur}/${totalRooms} 空间${name ? `：${name}` : ""} (${progress}%)…`;
    }
  }
  return `${getVideoStageLabel(stage, lang)} · ${progress}%`;
}

export function AiVideoRenderPanel(props: {
  design: Design;
  fp: Floorplan;
  baseFloorplan?: Floorplan;
  allPlacements?: Placement[];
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
  onCaptureWholeHouseTour?: WholeHouseTourCaptureFn;
  bookmarks?: CameraBookmark[];
  onFocusBookmark?: (bm: CameraBookmark) => void;
}) {
  const {
    design,
    fp,
    baseFloorplan,
    allPlacements,
    roomId,
    setRoomId,
    catalog,
    lang,
    t,
    isDemoHome,
    initialCaptureDataUrl,
    latestAiImageDataUrl,
    onCaptureRoom3D,
    onCaptureWholeHouseTour,
    bookmarks = [],
    onFocusBookmark,
  } = props;

  const { handleAuthRequired } = useAuth();

  // Default to Whole-House Multi-Room Walkthrough mode
  const [videoMode, setVideoMode] = useState<VideoGenerationMode>("whole_house");
  const [enhanceKeyframes, setEnhanceKeyframes] = useState(false);

  // Single-room mode controls
  const [motionPreset, setMotionPreset] = useState<VideoMotionPreset>("push_in");
  const [customPrompt, setCustomPrompt] = useState("");
  const [startFrameUrl, setStartFrameUrl] = useState<string>("");
  const [startFrameSource, setStartFrameSource] = useState<"h3_image" | "3d_live" | "2d_fallback">("3d_live");
  const [lastFrameUrl, setLastFrameUrl] = useState<string>("");
  const [lastFrameLabel, setLastFrameLabel] = useState<string>("");
  const [activeCameraKey, setActiveCameraKey] = useState<string>(roomId || "living");

  // Plan all tourable rooms for Whole-House mode
  const plannedRooms: WholeHouseTourRoomPlan[] = useMemo(
    () =>
      planWholeHouseTour({
        floorplan: baseFloorplan ?? fp,
        placements: allPlacements ?? design.placements,
        catalog,
        levels: design.levels,
        stylePrompt: customPrompt.trim() || undefined,
      }),
    [baseFloorplan, fp, allPlacements, design.placements, design.levels, catalog, customPrompt],
  );

  const plannedRoomsSignature = useMemo(() => plannedRooms.map((r) => r.id).join("|"), [plannedRooms]);
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>(() =>
    plannedRooms.filter((r) => r.defaultSelected).map((r) => r.id),
  );

  // Keep selectedRoomIds synced when floorplan changes
  useEffect(() => {
    const validIds = new Set(plannedRooms.map((r) => r.id));
    setSelectedRoomIds((prev) => {
      const kept = prev.filter((id) => validIds.has(id));
      if (kept.length > 0) return kept.slice(0, WHOLE_HOUSE_MAX_ROOMS);
      return plannedRooms.filter((r) => r.defaultSelected).map((r) => r.id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plannedRoomsSignature]);

  const orderedSelectedRooms = useMemo(() => {
    const map = new Map(plannedRooms.map((r) => [r.id, r]));
    return selectedRoomIds.map((id) => map.get(id)).filter((r): r is WholeHouseTourRoomPlan => Boolean(r));
  }, [plannedRooms, selectedRoomIds]);

  // Playback & generation state
  const [videoResult, setVideoResult] = useState<VideoGenerationResult | null>(null);
  const [capturing3d, setCapturing3d] = useState(false);
  const [captureProgress, setCaptureProgress] = useState<{
    index: number;
    total: number;
    roomName: string;
    thumbs: Array<{ id: string; name: string; url: string }>;
  } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [activeGenMode, setActiveGenMode] = useState<VideoGenerationMode>("whole_house");
  const [stage, setStage] = useState<VideoTaskStage>("queued");
  const [progress, setProgress] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveRoomIndex, setLiveRoomIndex] = useState<number | undefined>(undefined);
  const [liveTotalRooms, setLiveTotalRooms] = useState<number | undefined>(undefined);
  const [liveRoomName, setLiveRoomName] = useState<string | undefined>(undefined);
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

  // Seed starting frame for Single-Room mode & background poster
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

  // Zero-login instant showcase playback (whole-house manifest + chapters[])
  const loadShowcaseDemoVideo = useCallback(
    async (requestedMode: VideoGenerationMode = "whole_house") => {
      stopPolling();
      setGenerating(false);
      setCapturing3d(false);
      setErr("");
      try {
        const res = await fetch("/api/render/video", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            showcase: true,
            showcaseDemo: true,
            mode: requestedMode,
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
    },
    [design.id, roomId, stopPolling],
  );

  // Auto-load real MiniMax-H3 showcase video immediately on official demo showroom
  useEffect(() => {
    if (isDemoHome && !videoResult && !generating && !capturing3d) {
      void loadShowcaseDemoVideo("whole_house");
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
          if (typeof data.currentRoomIndex === "number") {
            setLiveRoomIndex(data.currentRoomIndex);
          }
          if (typeof data.totalRooms === "number") {
            setLiveTotalRooms(data.totalRooms);
          }
          if (typeof data.currentRoomName === "string") {
            setLiveRoomName(data.currentRoomName);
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

  // Live Whole-House Multi-Room Generation (auto-capture 3D rooms -> POST /api/render/video mode="whole_house")
  const runWholeHouseGeneration = useCallback(
    async (opts?: { forceRegenerate?: boolean }) => {
      if (generating || capturing3d) return;
      if (orderedSelectedRooms.length < WHOLE_HOUSE_MIN_ROOMS) {
        setErr(t("aiVideoNoTourRooms"));
        return;
      }

      stopPolling();
      setErr("");
      setActiveGenMode("whole_house");
      setCapturing3d(true);
      setCaptureProgress({
        index: 0,
        total: orderedSelectedRooms.length,
        roomName: orderedSelectedRooms[0].name[lang] ?? orderedSelectedRooms[0].name["zh-Hans"],
        thumbs: [],
      });

      const thumbs: Array<{ id: string; name: string; url: string }> = [];
      let capturedFrames: Array<{ id: string; roomId: string; firstFrameDataUrl: string | null; lastFrameDataUrl: string | null }> = [];

      try {
        if (onCaptureWholeHouseTour) {
          capturedFrames = await onCaptureWholeHouseTour(orderedSelectedRooms, {
            width: 960,
            height: 544,
            lang,
            chainMode: DEFAULT_VIDEO_CHAIN_MODE,
            onProgress: (p) => {
              if (!mountedRef.current) return;
              if (p.firstFrameDataUrl) {
                thumbs.push({ id: orderedSelectedRooms[p.roomIndex]?.id ?? p.roomId, name: p.roomName, url: p.firstFrameDataUrl });
              }
              setCaptureProgress({
                index: p.roomIndex,
                total: p.totalRooms,
                roomName: p.roomName,
                thumbs: [...thumbs],
              });
            },
          });
        } else {
          capturedFrames = orderedSelectedRooms.map((r) => ({
            id: r.id,
            roomId: r.roomId,
            firstFrameDataUrl: null,
            lastFrameDataUrl: null,
          }));
        }

        if (!mountedRef.current) return;

        // Build clean room payloads for FL2VA First-Last-Frame Chaining:
        // [room[0].first, room[1].first, ..., room[N-1].first] + room[N-1].last (for smooth closing glide)
        const tourRoomsPayload: WholeHouseTourRoomInput[] = orderedSelectedRooms.map((planRoom, idx) => {
          const cap = capturedFrames[idx];
          const isFinalRoom = idx === orderedSelectedRooms.length - 1;
          let firstUrl = cap?.firstFrameDataUrl ?? null;
          let lastUrl = isFinalRoom ? (cap?.lastFrameDataUrl ?? null) : null;
          if (!firstUrl) {
            const fallback = captureFrameForRoom(planRoom.roomId, planRoom.startPose);
            firstUrl = fallback.url;
          }
          if (isFinalRoom && !lastUrl) {
            const fallbackEnd = onCaptureRoom3D?.(planRoom.roomId, {
              width: 960,
              height: 544,
              customCamera: planRoom.endPose,
            });
            if (fallbackEnd) lastUrl = fallbackEnd;
          }
          return {
            id: planRoom.id,
            name: planRoom.name["zh-Hans"] || planRoom.name.en,
            nameEn: planRoom.name.en,
            prompt: planRoom.promptEn,
            firstFrameDataUrl: firstUrl,
            ...(lastUrl ? { lastFrameDataUrl: lastUrl } : {}),
          };
        });

        setCapturing3d(false);
        setGenerating(true);
        setStage("queued");
        setProgress(4);
        setElapsedSec(0);
        setLiveRoomIndex(0);
        setLiveTotalRooms(tourRoomsPayload.length);
        setLiveRoomName(orderedSelectedRooms[0].name[lang] ?? orderedSelectedRooms[0].name["zh-Hans"]);
        startedAtRef.current = Date.now();

        tickTimerRef.current = setInterval(() => {
          if (!mountedRef.current) return;
          setElapsedSec(Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000)));
        }, 1000);

        const res = await fetch("/api/render/video", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "whole_house",
            chainMode: DEFAULT_VIDEO_CHAIN_MODE,
            designId: design.id,
            stylePrompt: customPrompt.trim() || undefined,
            ratio: "16:9",
            width: 960,
            height: 544,
            clipDuration: DEFAULT_WHOLE_HOUSE_CLIP_DURATION_SEC,
            transitionSeconds: DEFAULT_WHOLE_HOUSE_TRANSITION_SEC,
            enhanceKeyframes,
            rooms: tourRoomsPayload,
            forceRegenerate: Boolean(opts?.forceRegenerate),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as VideoGenerationResult & { error?: string; code?: string };
        if (!mountedRef.current) return;

        if (
          handleAuthRequired(res, data as Record<string, unknown>, {
            actionLabel: t("aiVideoGenerateWholeHouseBtn"),
            onAuthed: () => {
              void runWholeHouseGeneration(opts);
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
          if (typeof data.totalRooms === "number") setLiveTotalRooms(data.totalRooms);
          pollVideoTask(data.taskId);
          return;
        }

        throw new Error(data.error || "Invalid whole-house video task response.");
      } catch (ex) {
        stopPolling();
        if (mountedRef.current) {
          setCapturing3d(false);
          setGenerating(false);
          setStage("failed");
          setErr((ex as Error).message);
        }
      }
    },
    [
      generating,
      capturing3d,
      orderedSelectedRooms,
      t,
      stopPolling,
      lang,
      onCaptureWholeHouseTour,
      captureFrameForRoom,
      onCaptureRoom3D,
      design.id,
      customPrompt,
      enhanceKeyframes,
      handleAuthRequired,
      pollVideoTask,
    ],
  );

  // Legacy Single-Room 5s Generation
  const runSingleRoomGeneration = useCallback(
    async (opts?: { forceRegenerate?: boolean }) => {
      if (generating || capturing3d) return;
      stopPolling();
      setErr("");
      setActiveGenMode("single_room");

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
      setLiveRoomIndex(undefined);
      setLiveTotalRooms(undefined);
      setLiveRoomName(undefined);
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
            mode: "single_room",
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
              void runSingleRoomGeneration(opts);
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
      capturing3d,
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

  // Room toggle & reorder handlers for Whole-House mode
  const handleToggleTourRoom = (id: string) => {
    setSelectedRoomIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= WHOLE_HOUSE_MIN_ROOMS) return prev;
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= WHOLE_HOUSE_MAX_ROOMS) return prev;
      return [...prev, id];
    });
  };

  const handleMoveTourRoom = (id: string, delta: -1 | 1) => {
    setSelectedRoomIds((prev) => {
      const idx = prev.indexOf(id);
      if (idx < 0) return prev;
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleResetCoreRooms = () => {
    setSelectedRoomIds(plannedRooms.filter((r) => r.defaultSelected).map((r) => r.id));
  };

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

  const isBusy = generating || capturing3d;
  const activeStepIdx = getVideoStageStepIndex(stage, activeGenMode);
  const progressSteps = activeGenMode === "whole_house" ? WHOLE_HOUSE_PROGRESS_STEPS : VIDEO_PROGRESS_STEPS;
  const currentRoomObj = fp.rooms.find((r) => r.id === roomId);
  const resolvedVideoUrl = videoResult?.videoUrl ? resolvePublicAssetUrl(videoResult.videoUrl) : "";
  const downloadHref = resolvedVideoUrl
    ? resolvedVideoUrl.startsWith("/api/render/video/file/")
      ? `${resolvedVideoUrl}?download=1`
      : resolvedVideoUrl
    : "";

  const isDualFrameMode = videoMode === "single_room" && motionPreset === "first_last_flythrough";
  const estimatedTourSec = estimateWholeHouseDurationSec(
    orderedSelectedRooms.length,
    DEFAULT_WHOLE_HOUSE_CLIP_DURATION_SEC,
    DEFAULT_WHOLE_HOUSE_TRANSITION_SEC,
    DEFAULT_VIDEO_CHAIN_MODE,
  );
  const isMultiFloorPlan = useMemo(
    () => new Set(plannedRooms.map((r) => r.levelIndex)).size > 1,
    [plannedRooms],
  );

  // Order list for display: selected rooms first (in exact tour order), followed by unselected rooms
  const displayRooms = useMemo(() => {
    const selectedSet = new Set(selectedRoomIds);
    const map = new Map(plannedRooms.map((r) => [r.id, r]));
    const selected = selectedRoomIds.map((id) => map.get(id)).filter((r): r is WholeHouseTourRoomPlan => Boolean(r));
    const unselected = plannedRooms.filter((r) => !selectedSet.has(r.id));
    return [...selected, ...unselected];
  }, [plannedRooms, selectedRoomIds]);

  return (
    <div className="ai-render-layout ai-video-layout" data-testid="ai-h3-video-panel" data-video-mode={videoMode}>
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
            {videoResult && !isBusy && (
              <span className="muted tiny">
                {videoResult.showcase
                  ? `${videoResult.durationSec.toFixed(1)}s · ${videoResult.width}×${videoResult.height}`
                  : videoResult.cached
                    ? `${t("aiVideoCachedReady")} · ${videoResult.durationSec.toFixed(1)}s`
                    : `${t("aiVideoLiveReady")} · ${videoResult.durationSec.toFixed(1)}s`}
              </span>
            )}
          </div>

          <div className="ai-render-stage-actions">
            {videoResult?.videoUrl && !isBusy && (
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
                  download={`kanshan-minimax-h3-${videoResult.mode === "whole_house" ? "whole-house" : roomId || "room"}.mp4`}
                  data-testid="ai-video-download-btn"
                >
                  ⬇ {t("aiVideoDownloadMp4Btn")}
                </a>
              </>
            )}
            {!videoResult?.videoUrl && !isBusy && videoMode === "single_room" && (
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
          {capturing3d && captureProgress ? (
            <div className="ai-video-progress-stage" data-testid="ai-video-capturing-card">
              {captureProgress.thumbs[captureProgress.thumbs.length - 1]?.url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={captureProgress.thumbs[captureProgress.thumbs.length - 1].url}
                  alt=""
                  className="ai-video-progress-bg"
                  aria-hidden="true"
                />
              )}
              <div className="ai-video-progress-overlay">
                <div className="ai-video-progress-head">
                  <span className="chip ok">3D Auto-Camera</span>
                  <span className="ai-video-elapsed">
                    {Math.min(captureProgress.total, captureProgress.index + 1)}/{captureProgress.total}
                  </span>
                </div>
                <h4 className="ai-video-progress-title">{t("aiVideoCapturing3dTitle")}</h4>
                <p className="ai-video-stage-text" data-testid="ai-video-capture-stage-label">
                  {formatCapturingProgress(captureProgress.index, captureProgress.total, captureProgress.roomName, lang)}
                </p>
                <div
                  className="ai-video-progress-track"
                  role="progressbar"
                  aria-valuenow={Math.round(((captureProgress.index + 1) / Math.max(1, captureProgress.total)) * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <i
                    style={{
                      width: `${Math.max(10, Math.round(((captureProgress.index + 1) / Math.max(1, captureProgress.total)) * 100))}%`,
                    }}
                  />
                </div>
                {captureProgress.thumbs.length > 0 && (
                  <div className="ai-video-capture-thumbs" data-testid="ai-video-capture-thumbs">
                    {captureProgress.thumbs.map((thumb, idx) => (
                      <div key={thumb.id} className="ai-video-capture-thumb">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={thumb.url} alt={thumb.name} />
                        <span>
                          {idx + 1} {thumb.name}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : generating ? (
            <div className="ai-video-progress-stage" data-testid="ai-video-progress-card">
              {(captureProgress?.thumbs?.[0]?.url || startFrameUrl) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={captureProgress?.thumbs?.[0]?.url || startFrameUrl}
                  alt=""
                  className="ai-video-progress-bg"
                  aria-hidden="true"
                />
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
                  {formatLiveRoomStageText({
                    stage,
                    progress,
                    mode: activeGenMode,
                    currentRoomIndex: liveRoomIndex,
                    totalRooms: liveTotalRooms,
                    currentRoomName: liveRoomName,
                    lang,
                  })}
                </p>

                <div
                  className="ai-video-progress-track"
                  role="progressbar"
                  aria-valuenow={progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <i style={{ width: `${Math.max(4, Math.min(100, progress))}%` }} />
                </div>

                <ol className="ai-video-stepper" data-testid="ai-video-stepper">
                  {progressSteps.map((stepItem, idx) => {
                    const state = idx < activeStepIdx ? "done" : idx === activeStepIdx ? "active" : "pending";
                    return (
                      <li key={stepItem.key} className={`ai-video-step ${state}`}>
                        <span className="ai-video-step-dot">{state === "done" ? "✓" : idx + 1}</span>
                        <span>{stepItem.label[lang]}</span>
                      </li>
                    );
                  })}
                </ol>

                <p className="ai-video-eta-note">
                  {activeGenMode === "whole_house" ? t("aiVideoWholeHouseEtaHint") : t("aiVideoEtaHint")}
                </p>
              </div>
            </div>
          ) : videoResult?.videoUrl && !isDualFrameMode ? (
            <RoomChapterVideoPlayer
              src={resolvePublicAssetUrl(videoResult.videoUrl)}
              poster={resolvePublicAssetUrl(videoResult.posterUrl || startFrameUrl || SHOWCASE_DEMO_POSTER_URL)}
              chapters={videoResult.chapters}
              lang={lang}
              muted={muted}
              onMutedChange={setMuted}
              loop
              videoRefExternal={videoRef}
              videoTestId="ai-h3-video-player"
              wrapTestId="ai-video-player-wrap"
              chaptersTestId="ai-video-chapter-pills"
              pillTestId="ai-video-current-chapter-pill"
            />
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
                {videoMode === "whole_house"
                  ? `🏠 ${formatEstimatedTourSummary(orderedSelectedRooms.length, estimatedTourSec, lang)}`
                  : startFrameSource === "h3_image"
                    ? t("aiVideoSourceFromH3Image")
                    : t("aiVideoSourceFrom3D")}
              </span>
            </div>
          )}
        </div>

        {/* Footer caption when playing showcase or generated video */}
        {videoResult?.videoUrl && !isBusy && (
          <div className="ai-video-caption-bar" data-testid="ai-video-caption-bar">
            <span className="ai-video-caption-text">
              {videoResult.showcase
                ? t("aiVideoShowcaseCaption")
                : `${videoResult.model} · ${videoResult.width}×${videoResult.height} · ${videoResult.fps}fps · ${videoResult.durationSec.toFixed(1)}s`}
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
        {/* Mode Switcher: Whole-House (Default) vs Single-Room 5s */}
        <div className="ai-control-block">
          <div className="ai-video-mode-switch" role="tablist" aria-label={t("aiVideoTitle")} data-testid="ai-video-mode-switch">
            <button
              type="button"
              role="tab"
              aria-selected={videoMode === "whole_house"}
              className={`ai-video-mode-btn${videoMode === "whole_house" ? " active" : ""}`}
              data-testid="ai-video-mode-whole-house"
              disabled={isBusy}
              onClick={() => setVideoMode("whole_house")}
            >
              <span>🏠 {t("aiVideoModeWholeHouse")}</span>
              <em className="ai-video-mode-badge">{t("aiVideoModeWholeHouseBadge")}</em>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={videoMode === "single_room"}
              className={`ai-video-mode-btn${videoMode === "single_room" ? " active" : ""}`}
              data-testid="ai-video-mode-single-room"
              disabled={isBusy}
              onClick={() => setVideoMode("single_room")}
            >
              <span>🎥 {t("aiVideoModeSingleRoom")}</span>
            </button>
          </div>
        </div>

        {videoMode === "whole_house" ? (
          <>
            {/* Whole-House Room Selector & Order List */}
            <div className="ai-control-block" data-testid="ai-video-whole-house-rooms">
              <div className="row-between" style={{ gap: 8, flexWrap: "wrap" }}>
                <label className="ai-block-label" style={{ margin: 0 }}>
                  {t("aiVideoTourRoomsTitle")}
                </label>
                <button
                  type="button"
                  className="ai-video-preset-link"
                  data-testid="ai-video-select-core-btn"
                  disabled={isBusy}
                  onClick={handleResetCoreRooms}
                >
                  ✦ {t("aiVideoSelectCorePreset")}
                </button>
              </div>

              <div className="ai-video-tour-summary" data-testid="ai-video-tour-summary">
                <span>🔗 {t("aiVideoFl2vaChainBadge")} · {formatEstimatedTourSummary(orderedSelectedRooms.length, estimatedTourSec, lang)}</span>
                <span className="muted tiny">
                  {orderedSelectedRooms.length}/{WHOLE_HOUSE_MAX_ROOMS}
                </span>
              </div>

              {displayRooms.length === 0 ? (
                <p className="muted tiny">{t("aiVideoNoTourRooms")}</p>
              ) : (
                <div className="ai-video-room-list" data-testid="ai-video-tour-room-list">
                  {displayRooms.map((r) => {
                    const orderIdx = selectedRoomIds.indexOf(r.id);
                    const isSelected = orderIdx >= 0;
                    const disableAdd = !isSelected && selectedRoomIds.length >= WHOLE_HOUSE_MAX_ROOMS;
                    const disableRemove = isSelected && selectedRoomIds.length <= WHOLE_HOUSE_MIN_ROOMS;
                    return (
                      <div
                        key={r.id}
                        className={`ai-video-room-chip${isSelected ? " selected" : ""}`}
                        data-room-id={r.id}
                        data-selected={isSelected ? "true" : "false"}
                        data-testid={`ai-video-tour-room-${r.id}`}
                      >
                        <button
                          type="button"
                          className="ai-video-room-toggle"
                          disabled={isBusy || disableAdd || disableRemove}
                          aria-pressed={isSelected}
                          onClick={() => handleToggleTourRoom(r.id)}
                        >
                          <span className="ai-video-room-step">{isSelected ? orderIdx + 1 : "+"}</span>
                          <span className="ai-video-room-info">
                            <b>{r.name[lang] ?? r.name["zh-Hans"]}</b>
                            <small>
                              {r.area.toFixed(1)} m²
                              {isMultiFloorPlan && r.levelLabel ? ` · ${r.levelLabel[lang]}` : ""}
                            </small>
                          </span>
                        </button>
                        {isSelected && selectedRoomIds.length > 1 && (
                          <div className="ai-video-room-order">
                            <button
                              type="button"
                              aria-label={t("aiVideoMoveUp")}
                              title={t("aiVideoMoveUp")}
                              disabled={isBusy || orderIdx === 0}
                              data-testid={`ai-video-room-up-${r.id}`}
                              onClick={() => handleMoveTourRoom(r.id, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              aria-label={t("aiVideoMoveDown")}
                              title={t("aiVideoMoveDown")}
                              disabled={isBusy || orderIdx === selectedRoomIds.length - 1}
                              data-testid={`ai-video-room-down-${r.id}`}
                              onClick={() => handleMoveTourRoom(r.id, 1)}
                            >
                              ↓
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Quality Toggle: Standard Fast vs Cinema Refined (enhanceKeyframes) */}
            <div className="ai-control-block" data-testid="ai-video-quality-toggle">
              <label className="ai-block-label">{t("aiVideoQualityTitle")}</label>
              <div className="ai-video-quality-grid" role="radiogroup" aria-label={t("aiVideoQualityTitle")}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!enhanceKeyframes}
                  className={`ai-video-quality-card${!enhanceKeyframes ? " active" : ""}`}
                  data-testid="ai-video-quality-fast"
                  disabled={isBusy}
                  onClick={() => setEnhanceKeyframes(false)}
                >
                  <b>⚡ {t("aiVideoQualityFast")}</b>
                  <small>{t("aiVideoQualityFastSub")}</small>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={enhanceKeyframes}
                  className={`ai-video-quality-card${enhanceKeyframes ? " active" : ""}`}
                  data-testid="ai-video-quality-cinema"
                  disabled={isBusy}
                  onClick={() => setEnhanceKeyframes(true)}
                >
                  <b>✦ {t("aiVideoQualityCinema")}</b>
                  <small>{t("aiVideoQualityCinemaSub")}</small>
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Legacy Single-Room Selector */}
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
          </>
        )}

        {/* Custom Motion / Atmosphere Direction Prompt */}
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
            disabled={isBusy}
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
          disabled={isBusy || (videoMode === "whole_house" && orderedSelectedRooms.length === 0)}
          data-testid="ai-video-generate-btn"
          onClick={() =>
            videoMode === "whole_house"
              ? void runWholeHouseGeneration({ forceRegenerate: isDemoHome })
              : void runSingleRoomGeneration({ forceRegenerate: isDemoHome })
          }
        >
          {capturing3d
            ? t("aiVideoCapturing3dTitle")
            : generating
              ? `${getVideoStageLabel(stage, lang)} (${elapsedSec}s)`
              : videoMode === "whole_house"
                ? `🎬 ${t("aiVideoGenerateWholeHouseBtn")}`
                : isDemoHome
                  ? `⚡ ${t("aiVideoRegenerateLiveBtn")}`
                  : `🎬 ${t("aiVideoGenerateBtn")}`}
        </button>

        {/* Secondary Instant Showcase Button (Zero-Login) */}
        <button
          type="button"
          className="btn-pill ghost small ai-video-showcase-btn"
          disabled={isBusy}
          data-testid="ai-video-showcase-btn"
          onClick={() => {
            if (videoMode === "single_room") setMotionPreset("push_in");
            void loadShowcaseDemoVideo(videoMode);
          }}
        >
          ▶ {videoMode === "whole_house" ? t("aiVideoShowcaseWholeHouseBtn") : t("aiVideoShowcaseBtn")}
        </button>
      </aside>
    </div>
  );
}
