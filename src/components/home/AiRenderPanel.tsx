"use client";

// Stage 10: Geometry-Constrained AI 10-Second Photoreal Render, Local Brush Mask Inpainting,
// and Raw-Room Virtual Staging UI. Matches Modern Kujiale/Coohom pure-white design system.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AI_RENDER_STYLES,
  AI_RENDER_STYLE_PRESETS,
  buildArchitecturalPrompt,
  extractGuideFromCanvas,
  renderArchitecturalRoomCanvas,
  type AiRenderResult,
  type AiRenderStyle,
} from "@/lib/home/aiRender";
import type { CatalogItem, Design, Floorplan, Lang, Room } from "@/lib/home/types";
import { useAuth } from "@/components/auth/AuthProvider";
import { T } from "./i18n";

const ROOM_KINDS: readonly Room["kind"][] = ["living", "bedroom", "kitchen", "bathroom", "balcony", "other"];

const ROOM_KIND_LABEL: Record<Room["kind"], Record<Lang, string>> = {
  living: { en: "Living Room", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
  dining: { en: "Dining Room", "zh-Hans": "餐厅", "zh-Hant": "餐廳", ja: "ダイニング" },
  bedroom: { en: "Bedroom", "zh-Hans": "卧室", "zh-Hant": "睡房", ja: "寝室" },
  washitsu: { en: "Washitsu", "zh-Hans": "和室", "zh-Hant": "和室", ja: "和室" },
  study: { en: "Study", "zh-Hans": "书房", "zh-Hant": "書房", ja: "書斎" },
  kitchen: { en: "Kitchen", "zh-Hans": "厨房", "zh-Hant": "廚房", ja: "キッチン" },
  bathroom: { en: "Bathroom", "zh-Hans": "卫生间", "zh-Hant": "浴室", ja: "浴室" },
  laundry: { en: "Laundry", "zh-Hans": "洗衣房", "zh-Hant": "洗衣房", ja: "ランドリー" },
  genkan: { en: "Genkan Entry", "zh-Hans": "玄关", "zh-Hant": "玄關", ja: "玄関" },
  basement: { en: "Basement", "zh-Hans": "地下室", "zh-Hant": "地庫", ja: "地下室" },
  garage: { en: "Garage", "zh-Hans": "车库", "zh-Hant": "車庫", ja: "ガレージ" },
  stairwell: { en: "Stairwell", "zh-Hans": "楼梯间", "zh-Hant": "樓梯間", ja: "階段室" },
  void: { en: "Atrium Void", "zh-Hans": "挑空中庭", "zh-Hant": "挑空中庭", ja: "吹き抜け" },
  balcony: { en: "Balcony", "zh-Hans": "阳台", "zh-Hant": "露台", ja: "バルコニー" },
  terrace: { en: "Terrace", "zh-Hans": "露台", "zh-Hant": "屋頂露台", ja: "テラス" },
  courtyard: { en: "Courtyard", "zh-Hans": "庭院", "zh-Hant": "庭院", ja: "庭・中庭" },
  other: { en: "Study / Flex", "zh-Hans": "书房/多功能", "zh-Hant": "書房/多功能", ja: "書斎・多目的室" },
};

/** Generate a realistic bare-concrete raw room photo on canvas so users can test Virtual Staging in 1 click. */
function buildSampleRawRoomDataUrl(): string {
  const c = document.createElement("canvas");
  c.width = 880;
  c.height = 540;
  const ctx = c.getContext("2d");
  if (!ctx) return "";

  const bl = 175;
  const br = 705;
  const bt = 96;
  const bb = 365;

  // Raw concrete ceiling
  ctx.fillStyle = "#B6BAC0";
  ctx.fillRect(0, 0, c.width, c.height);

  // Left concrete wall
  ctx.fillStyle = "#9EA4AC";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(bl, bt);
  ctx.lineTo(bl, bb);
  ctx.lineTo(0, c.height);
  ctx.closePath();
  ctx.fill();

  // Right concrete wall
  ctx.fillStyle = "#959BA3";
  ctx.beginPath();
  ctx.moveTo(c.width, 0);
  ctx.lineTo(br, bt);
  ctx.lineTo(br, bb);
  ctx.lineTo(c.width, c.height);
  ctx.closePath();
  ctx.fill();

  // Back bare cement wall
  ctx.fillStyle = "#A9AFB7";
  ctx.fillRect(bl, bt, br - bl, bb - bt);

  // Raw floor screed
  ctx.fillStyle = "#7D828A";
  ctx.beginPath();
  ctx.moveTo(bl, bb);
  ctx.lineTo(br, bb);
  ctx.lineTo(c.width, c.height);
  ctx.lineTo(0, c.height);
  ctx.closePath();
  ctx.fill();

  // Subtle concrete formwork seams & patches
  ctx.strokeStyle = "rgba(51, 65, 85, 0.25)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bl, bt, br - bl, bb - bt);
  for (let i = 1; i < 4; i++) {
    const x = bl + ((br - bl) * i) / 4;
    ctx.beginPath();
    ctx.moveTo(x, bt);
    ctx.lineTo(x, bb);
    ctx.stroke();
  }

  // Raw aluminum construction window opening
  const wx = bl + 210;
  const wy = bt + 32;
  const ww = 250;
  const wh = 180;
  const sky = ctx.createLinearGradient(wx, wy, wx, wy + wh);
  sky.addColorStop(0, "#BFD9F2");
  sky.addColorStop(1, "#E8F1FA");
  ctx.fillStyle = sky;
  ctx.fillRect(wx, wy, ww, wh);
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 5;
  ctx.strokeRect(wx, wy, ww, wh);
  ctx.beginPath();
  ctx.moveTo(wx + ww / 2, wy);
  ctx.lineTo(wx + ww / 2, wy + wh);
  ctx.stroke();

  // Exposed construction conduit line on left wall
  ctx.strokeStyle = "#64748B";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(bl + 52, bt + 26);
  ctx.lineTo(bl + 52, bb - 60);
  ctx.stroke();
  ctx.fillStyle = "#475569";
  ctx.fillRect(bl + 44, bb - 72, 16, 16);

  return c.toDataURL("image/png");
}

function readFileAsScaledDataUrl(file: File, maxDim = 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas unavailable"));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/png"));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function AiRenderPanel(props: {
  mode: "fast_render" | "virtual_staging";
  design: Design;
  fp: Floorplan;
  roomId: string;
  setRoomId: (id: string) => void;
  catalog: Map<string, CatalogItem>;
  lang: Lang;
  t: (k: keyof typeof T) => string;
  locked: boolean;
  initialCaptureDataUrl?: string | null;
  onCaptureRoom3D?: (roomId?: string, opts?: { width?: number; height?: number }) => string | null;
}) {
  const { mode, design, fp, roomId, setRoomId, catalog, lang, t, locked, initialCaptureDataUrl, onCaptureRoom3D } = props;
  const { handleAuthRequired } = useAuth();

  // Shared controls
  const [style, setStyle] = useState<AiRenderStyle>("cream_wood");
  const [promptOverride, setPromptOverride] = useState("");
  const [bypassCache, setBypassCache] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<AiRenderResult | null>(null);
  const [wipePct, setWipePct] = useState(52);
  const [compareView, setCompareView] = useState<"slider" | "side_by_side" | "after_only">("slider");
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  // Fast-render source capture + interactive brush mask state
  const [sourceDataUrl, setSourceDataUrl] = useState<string>("");
  const [guideDataUrl, setGuideDataUrl] = useState<string>("");
  const [edgeDensity, setEdgeDensity] = useState<number>(0);
  const [captureSource, setCaptureSource] = useState<"3d_live" | "2d_fallback">(
    initialCaptureDataUrl ? "3d_live" : "2d_fallback",
  );
  const [brushEnabled, setBrushEnabled] = useState(false);
  const [brushSize, setBrushSize] = useState(30);
  const [hasMaskStrokes, setHasMaskStrokes] = useState(false);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const usedInitialCaptureRef = useRef(false);
  const captureSeqRef = useRef(0);
  const captureSourceRef = useRef<"3d_live" | "2d_fallback">(initialCaptureDataUrl ? "3d_live" : "2d_fallback");

  // Virtual staging state
  const [rawPhotoUrl, setRawPhotoUrl] = useState<string>("");
  const [stagingRoomKind, setStagingRoomKind] = useState<Room["kind"]>("living");
  const [stagingAreaM2, setStagingAreaM2] = useState<number>(22);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Before/After wipe drag tracking (stage & fullscreen modal)
  const compareRef = useRef<HTMLDivElement | null>(null);
  const modalCompareRef = useRef<HTMLDivElement | null>(null);
  const draggingWipeRef = useRef(false);

  const applyDataUrlCapture = useCallback(
    (dataUrl: string, source: "3d_live" | "2d_fallback") => {
      const seq = ++captureSeqRef.current;
      // Show image immediately to avoid any blank frame while Sobel guide extracts
      setSourceDataUrl(dataUrl);
      setCaptureSource(source);
      captureSourceRef.current = source;

      const img = new Image();
      img.onload = () => {
        if (seq !== captureSeqRef.current) return;
        const maxW = 1344;
        const scale = Math.min(1, maxW / Math.max(1, img.width));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const extracted = extractGuideFromCanvas(c);
        if (seq !== captureSeqRef.current) return;
        setSourceDataUrl(extracted.beforeDataUrl);
        setGuideDataUrl(extracted.guideDataUrl);
        setEdgeDensity(extracted.edgeDensity);
        setCaptureSource(source);
        captureSourceRef.current = source;
      };
      img.src = dataUrl;
    },
    [],
  );

  // Capture live Three.js interior camera frame FIRST; only fall back to 2D architectural canvas when WebGL fails
  const refreshRoomCapture = useCallback(
    (opts?: { preferInitial?: boolean; targetRoomId?: string }) => {
      const targetId = opts?.targetRoomId ?? roomId;
      const live3d = onCaptureRoom3D?.(targetId, { width: 1280, height: 800 }) ?? null;
      if (live3d) {
        usedInitialCaptureRef.current = true;
        applyDataUrlCapture(live3d, "3d_live");
        return true;
      }

      if (opts?.preferInitial && initialCaptureDataUrl && !usedInitialCaptureRef.current) {
        usedInitialCaptureRef.current = true;
        applyDataUrlCapture(initialCaptureDataUrl, "3d_live");
        return true;
      }

      captureSeqRef.current += 1;
      const canvas = renderArchitecturalRoomCanvas(fp, design, targetId, catalog, 1280, 800);
      const extracted = extractGuideFromCanvas(canvas);
      setSourceDataUrl(extracted.beforeDataUrl);
      setGuideDataUrl(extracted.guideDataUrl);
      setEdgeDensity(extracted.edgeDensity);
      setCaptureSource("2d_fallback");
      captureSourceRef.current = "2d_fallback";
      return false;
    },
    [fp, design, roomId, catalog, initialCaptureDataUrl, onCaptureRoom3D, applyDataUrlCapture],
  );

  useEffect(() => {
    if (mode === "fast_render") {
      // Immediately seed view (uses pre-captured 3D frame or immediate live 3D frame)
      const gotImmediate3D = refreshRoomCapture({ preferInitial: !usedInitialCaptureRef.current, targetRoomId: roomId });

      // After Scene3D commits photoCaptureMode (ceilings + solid walls + interior lighting), recapture crisp interior frame
      let cancelled = false;
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          if (cancelled) return;
          const refined = onCaptureRoom3D?.(roomId, { width: 1280, height: 800 }) ?? null;
          if (refined) {
            applyDataUrlCapture(refined, "3d_live");
          }
        });
      });
      // Safety retry once if Scene3D chunk was still hydrating on initial mount
      const retryTimer = !gotImmediate3D
        ? setTimeout(() => {
            if (cancelled || captureSourceRef.current === "3d_live") return;
            const delayed = onCaptureRoom3D?.(roomId, { width: 1280, height: 800 }) ?? null;
            if (delayed) applyDataUrlCapture(delayed, "3d_live");
          }, 500)
        : null;

      return () => {
        cancelled = true;
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
        if (retryTimer) clearTimeout(retryTimer);
      };
    } else if (!rawPhotoUrl) {
      // Preload a clean bare-room sample so user sees instant before-state (and can upload their own photo anytime)
      setRawPhotoUrl(buildSampleRawRoomDataUrl());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, roomId]);

  // Close fullscreen modal on Escape
  useEffect(() => {
    if (!fullscreenOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreenOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreenOpen]);

  // Clear mask when switching rooms or mode
  const clearMask = useCallback(() => {
    const c = maskCanvasRef.current;
    if (c) {
      const ctx = c.getContext("2d");
      ctx?.clearRect(0, 0, c.width, c.height);
    }
    setHasMaskStrokes(false);
  }, []);

  useEffect(() => {
    setResult(null);
    setErr("");
    clearMask();
  }, [mode, roomId, clearMask]);

  const promptPreview = useMemo(() => {
    if (mode !== "fast_render") return null;
    return buildArchitecturalPrompt(design, fp, {
      roomId,
      style,
      promptOverride,
      hasMask: brushEnabled && hasMaskStrokes,
    });
  }, [mode, design, fp, roomId, style, promptOverride, brushEnabled, hasMaskStrokes]);

  // Brush drawing handlers on mask overlay
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = maskCanvasRef.current;
    if (!c) return null;
    const rect = c.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * c.width,
      y: ((e.clientY - rect.top) / rect.height) * c.height,
    };
  };

  const paintStroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const c = maskCanvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.strokeStyle = "rgba(37, 99, 235, 0.58)";
    ctx.fillStyle = "rgba(37, 99, 235, 0.58)";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = brushSize;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    setHasMaskStrokes(true);
  };

  const onMaskPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!brushEnabled || locked) return;
    const pt = getCanvasPoint(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPtRef.current = pt;
    paintStroke(pt, { x: pt.x + 0.5, y: pt.y + 0.5 });
  };

  const onMaskPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !brushEnabled) return;
    const pt = getCanvasPoint(e);
    if (!pt || !lastPtRef.current) return;
    paintStroke(lastPtRef.current, pt);
    lastPtRef.current = pt;
  };

  const onMaskPointerUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  /** Export the blue translucent brush layer as a clean white-on-transparent PNG mask for the API. */
  const exportMaskDataUrl = (): string | undefined => {
    const src = maskCanvasRef.current;
    if (!src || !hasMaskStrokes) return undefined;
    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(src, 0, 0);
    const img = ctx.getImageData(0, 0, out.width, out.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 10) {
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
        d[i + 3] = 255;
      } else {
        d[i] = 0;
        d[i + 1] = 0;
        d[i + 2] = 0;
        d[i + 3] = 0;
      }
    }
    ctx.putImageData(img, 0, 0);
    return out.toDataURL("image/png");
  };

  const updateWipeFromClientX = (clientX: number, targetEl?: HTMLDivElement | null) => {
    const el = targetEl ?? compareRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    setWipePct(Math.round(pct));
  };

  const handleUploadRawPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr("");
    try {
      const url = await readFileAsScaledDataUrl(file, 1344);
      setRawPhotoUrl(url);
      setResult(null);
    } catch (ex) {
      setErr((ex as Error).message);
    } finally {
      e.target.value = "";
    }
  };

  const runRender = async (opts?: { forceBypassCache?: boolean }) => {
    if (busy || locked) return;
    setBusy(true);
    setErr("");
    try {
      const effectiveBypassCache = Boolean(opts?.forceBypassCache ?? bypassCache);
      let payload: Record<string, unknown>;
      if (mode === "virtual_staging") {
        if (!rawPhotoUrl) throw new Error(t("aiRenderNeedPhoto"));
        payload = {
          kind: "virtual_staging",
          roomKind: stagingRoomKind,
          roomAreaM2: stagingAreaM2,
          style,
          rawPhotoDataUrl: rawPhotoUrl,
          customPrompt: promptOverride.trim() || undefined,
          bypassCache: effectiveBypassCache || undefined,
        };
      } else {
        // Refresh real Three.js 3D frame immediately before submitting (unless user painted pixel-aligned mask strokes)
        let activeSourceUrl = sourceDataUrl;
        if (!hasMaskStrokes && onCaptureRoom3D) {
          const fresh3d = onCaptureRoom3D(roomId, { width: 1280, height: 800 });
          if (fresh3d) {
            activeSourceUrl = fresh3d;
            applyDataUrlCapture(fresh3d, "3d_live");
          }
        }
        if (!activeSourceUrl) throw new Error(t("aiRenderNeedSource"));
        const maskDataUrl = brushEnabled && hasMaskStrokes ? exportMaskDataUrl() : undefined;
        payload = {
          kind: maskDataUrl ? "inpaint" : "fast_render",
          roomId,
          style,
          sourceImageDataUrl: activeSourceUrl,
          guideImageDataUrl: guideDataUrl || undefined,
          maskImageDataUrl: maskDataUrl,
          promptOverride: promptOverride.trim() || undefined,
          strength: 0.74,
          bypassCache: effectiveBypassCache || undefined,
        };
      }

      const res = await fetch(`/api/designs/${design.id}/ai-render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as AiRenderResult & { error?: string; code?: string };
      if (
        handleAuthRequired(res, data as Record<string, unknown>, {
          actionLabel: "继续 AI 效果图渲染",
          onAuthed: () => {
            void runRender(opts);
          },
        })
      ) {
        return;
      }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setResult(data);
      setCompareView("slider");
      setWipePct(50);
      setShowGuide(false);
    } catch (ex) {
      setErr((ex as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const previewSrc = mode === "virtual_staging" ? rawPhotoUrl : showGuide && guideDataUrl ? guideDataUrl : sourceDataUrl;
  const activeStylePreset = AI_RENDER_STYLE_PRESETS[style];
  const beforeLabel = mode === "fast_render" ? t("aiRenderAnchorLabel") : t("aiRenderBefore");
  const afterLabel =
    result?.mode === "cloud_ai"
      ? t("aiRenderCinematicLabel")
      : mode === "fast_render"
        ? t("aiRenderCinematicLabel")
        : t("aiRenderAfter");
  const resultModeBadgeText = result
    ? result.mode === "cloud_ai"
      ? result.cacheHit
        ? t("aiRenderModeCloudCached")
        : t("aiRenderModeCloud")
      : t("aiRenderModeStudio")
    : "";

  return (
    <div className="ai-render-layout" data-testid={mode === "virtual_staging" ? "virtual-staging-panel" : "ai-fast-render-panel"}>
      {/* Main Visual Stage: Before/After Drag Wipe Slider OR Live Source + Brush Mask */}
      <div className="ai-render-stage">
        <div className="ai-render-stage-bar">
          <div className="ai-render-stage-meta">
            {result ? (
              <>
                <span
                  className={`chip ${result.mode === "cloud_ai" ? "ok" : "plain"}`}
                  data-testid="ai-render-mode-badge"
                  data-mode={result.mode}
                  data-cache-hit={result.cacheHit ? "true" : "false"}
                >
                  {resultModeBadgeText}
                </span>
                <span className="muted tiny">
                  {activeStylePreset.label[lang]} · {(result.elapsedMs / 1000).toFixed(2)}s
                  {result.hasMask ? ` · ${t("aiRenderLocalInpaintBadge")}` : ""}
                </span>
              </>
            ) : mode === "virtual_staging" ? (
              <span className="muted tiny">{t("aiStagingStageHint")}</span>
            ) : (
              <>
                <span
                  className={`chip ${captureSource === "3d_live" ? "ok" : "plain"}`}
                  data-testid="ai-capture-source-badge"
                  data-source={captureSource}
                >
                  {captureSource === "3d_live" ? t("aiRenderSource3D") : t("aiRenderSource2D")}
                </span>
                <span className="muted tiny">
                  {t("aiRenderGuideReady")} · {Math.round(edgeDensity * 100)}% {t("aiRenderEdgeDensity")}
                </span>
              </>
            )}
          </div>
          <div className="ai-render-stage-actions">
            {mode === "fast_render" && !result && (
              <>
                <button
                  type="button"
                  className="btn-pill ghost small"
                  disabled={locked}
                  onClick={() => {
                    refreshRoomCapture({ preferInitial: false, targetRoomId: roomId });
                  }}
                  data-testid="ai-recapture-3d"
                >
                  {t("aiRenderRecapture3D")}
                </button>
                <button
                  type="button"
                  className={`btn-pill ghost small${showGuide ? " active-chip" : ""}`}
                  disabled={locked}
                  onClick={() => setShowGuide((v) => !v)}
                  data-testid="ai-toggle-guide"
                >
                  {showGuide ? t("aiRenderShowView") : t("aiRenderShowGuide")}
                </button>
                <button
                  type="button"
                  className={`btn-pill ghost small${brushEnabled ? " active-chip" : ""}`}
                  disabled={locked}
                  onClick={() => setBrushEnabled((v) => !v)}
                  data-testid="ai-toggle-brush"
                >
                  {t("aiRenderBrushTool")}
                </button>
              </>
            )}
            {result && (
              <>
                <div className="ai-view-seg" role="group" data-testid="ai-compare-view-modes">
                  {(
                    [
                      ["slider", "aiRenderViewSlider"],
                      ["side_by_side", "aiRenderViewSideBySide"],
                      ["after_only", "aiRenderViewAfterOnly"],
                    ] as const
                  ).map(([viewKey, labelKey]) => (
                    <button
                      key={viewKey}
                      type="button"
                      className={compareView === viewKey ? "active" : ""}
                      onClick={() => setCompareView(viewKey)}
                      data-testid={`ai-view-${viewKey}`}
                    >
                      {t(labelKey)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn-pill ghost small"
                  onClick={() => setFullscreenOpen(true)}
                  data-testid="ai-render-fullscreen"
                >
                  {t("aiRenderFullscreen")}
                </button>
                <button
                  type="button"
                  className="btn-pill ghost small"
                  disabled={busy || locked}
                  onClick={() => void runRender({ forceBypassCache: true })}
                  data-testid="ai-force-rerender"
                >
                  {t("aiRenderForceRerender")}
                </button>
                <button
                  type="button"
                  className="btn-pill ghost small"
                  onClick={() => setResult(null)}
                >
                  {t("aiRenderBackEdit")}
                </button>
                <a
                  className="btn-pill primary small"
                  href={result.afterDataUrl}
                  download={`kanshan-${mode}-${style}.png`}
                  data-testid="ai-render-download"
                >
                  {t("downloadFile")} PNG
                </a>
              </>
            )}
          </div>
        </div>

        <div className="ai-render-viewport">
          {result ? (
            compareView === "side_by_side" ? (
              <div className="ai-side-by-side" data-testid="ai-side-by-side-compare">
                <figure className="ai-side-card">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={result.beforeDataUrl} alt={beforeLabel} className="ai-compare-img" draggable={false} />
                  <figcaption className="ai-compare-tag left">{beforeLabel}</figcaption>
                </figure>
                <figure className="ai-side-card">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={result.afterDataUrl} alt={afterLabel} className="ai-compare-img" draggable={false} />
                  <figcaption className="ai-compare-tag right">{afterLabel}</figcaption>
                </figure>
              </div>
            ) : compareView === "after_only" ? (
              <div className="ai-source-wrap" data-testid="ai-after-only-view">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={result.afterDataUrl} alt={afterLabel} className="ai-compare-img" draggable={false} />
                <span className="ai-compare-tag right">{afterLabel}</span>
              </div>
            ) : (
              <div
                ref={compareRef}
                className="ai-compare-wrap"
                tabIndex={0}
                role="group"
                aria-label={t("aiRenderWipeSlider")}
                data-testid="ai-before-after-compare"
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") setWipePct((v) => Math.max(0, v - 5));
                  if (e.key === "ArrowRight") setWipePct((v) => Math.min(100, v + 5));
                }}
                onPointerDown={(e) => {
                  draggingWipeRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  updateWipeFromClientX(e.clientX, e.currentTarget);
                }}
                onPointerMove={(e) => {
                  if (draggingWipeRef.current) updateWipeFromClientX(e.clientX, e.currentTarget);
                }}
                onPointerUp={() => {
                  draggingWipeRef.current = false;
                }}
                onPointerCancel={() => {
                  draggingWipeRef.current = false;
                }}
              >
                {/* After image (full background) */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={result.afterDataUrl} alt={afterLabel} className="ai-compare-img" draggable={false} />
                {/* Before image (clipped left side) */}
                <div className="ai-compare-before" style={{ clipPath: `inset(0 ${100 - wipePct}% 0 0)` }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={result.beforeDataUrl} alt={beforeLabel} className="ai-compare-img" draggable={false} />
                </div>
                <div className="ai-compare-divider" style={{ left: `${wipePct}%` }} aria-hidden="true">
                  <span className="ai-compare-handle">⇄</span>
                </div>
                <span className="ai-compare-tag left">{beforeLabel}</span>
                <span className="ai-compare-tag right">{afterLabel}</span>
              </div>
            )
          ) : (
            <div className="ai-source-wrap">
              {previewSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previewSrc} alt="source" className="ai-source-img" draggable={false} />
              ) : (
                <div className="ai-source-empty">{t("aiRenderNeedPhoto")}</div>
              )}
              {mode === "fast_render" && brushEnabled && (
                <canvas
                  ref={maskCanvasRef}
                  width={1280}
                  height={800}
                  className="ai-mask-canvas"
                  data-testid="ai-mask-canvas"
                  onPointerDown={onMaskPointerDown}
                  onPointerMove={onMaskPointerMove}
                  onPointerUp={onMaskPointerUp}
                  onPointerCancel={onMaskPointerUp}
                />
              )}
            </div>
          )}
        </div>

        {/* Accessible range slider synced with Before/After Drag Wipe */}
        {result && compareView === "slider" && (
          <div className="ai-wipe-bar">
            <span className="muted tiny">{beforeLabel}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={wipePct}
              aria-label={t("aiRenderWipeSlider")}
              data-testid="ai-wipe-slider"
              onChange={(e) => setWipePct(Number(e.target.value))}
            />
            <span className="muted tiny">{afterLabel} ({wipePct}%)</span>
          </div>
        )}

        {/* Brush Controls bar when Local Mask Inpainting is enabled */}
        {mode === "fast_render" && brushEnabled && !result && (
          <div className="ai-brush-bar">
            <span className="muted tiny">{t("aiRenderBrushHint")}</span>
            <label className="ai-brush-size">
              <span className="tiny">{t("aiRenderBrushSize")}</span>
              <input
                type="range"
                min={14}
                max={72}
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
              />
            </label>
            <button type="button" className="btn-pill ghost small" onClick={clearMask} disabled={!hasMaskStrokes}>
              {t("aiRenderClearMask")}
            </button>
          </div>
        )}
      </div>

      {/* Right Control Panel */}
      <aside className="ai-render-sidebar">
        {mode === "fast_render" ? (
          <div className="ai-control-block">
            <label className="ai-block-label">{t("room")}</label>
            <div className="ai-room-pills">
              {fp.rooms.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={r.id === roomId ? "on" : ""}
                  disabled={locked}
                  onClick={() => setRoomId(r.id)}
                >
                  {r.name[lang]}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="ai-control-block">
            <label className="ai-block-label">{t("aiStagingUploadTitle")}</label>
            <div className="ai-upload-row">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={handleUploadRawPhoto}
              />
              <button
                type="button"
                className="btn-pill ghost small"
                disabled={locked}
                onClick={() => fileInputRef.current?.click()}
                data-testid="ai-staging-upload-btn"
              >
                {t("aiStagingUploadPhoto")}
              </button>
              <button
                type="button"
                className="btn-pill ghost small"
                disabled={locked}
                onClick={() => {
                  setRawPhotoUrl(buildSampleRawRoomDataUrl());
                  setResult(null);
                }}
                data-testid="ai-staging-sample-btn"
              >
                {t("aiStagingUseSample")}
              </button>
            </div>

            <div className="ai-staging-grid">
              <label className="field">
                <span>{t("aiStagingRoomKind")}</span>
                <select
                  value={stagingRoomKind}
                  disabled={locked}
                  onChange={(e) => setStagingRoomKind(e.target.value as Room["kind"])}
                  data-testid="ai-staging-room-select"
                >
                  {ROOM_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {ROOM_KIND_LABEL[k][lang]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("aiStagingAreaLabel")}</span>
                <input
                  type="number"
                  min={4}
                  max={120}
                  disabled={locked}
                  value={stagingAreaM2}
                  onChange={(e) => setStagingAreaM2(Math.max(4, Math.min(120, Number(e.target.value) || 18)))}
                />
              </label>
            </div>
          </div>
        )}

        {/* 6 Curated Photorealistic Styles */}
        <div className="ai-control-block">
          <label className="ai-block-label">{t("aiRenderStyleTitle")}</label>
          <div className="ai-style-grid" role="radiogroup" aria-label={t("aiRenderStyleTitle")}>
            {AI_RENDER_STYLES.map((id) => {
              const preset = AI_RENDER_STYLE_PRESETS[id];
              const active = style === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={locked}
                  className={`ai-style-card${active ? " active" : ""}`}
                  data-style={id}
                  onClick={() => setStyle(id)}
                >
                  <div className="ai-style-swatches" aria-hidden="true">
                    {preset.swatch.map((hex, i) => (
                      <i key={i} style={{ background: hex }} />
                    ))}
                  </div>
                  <b>{preset.label[lang]}</b>
                  <small>{preset.blurb[lang]}</small>
                </button>
              );
            })}
          </div>
        </div>

        {/* Prompt override / Local Inpainting instruction */}
        <div className="ai-control-block">
          <label className="ai-block-label" htmlFor="ai-render-prompt">
            {brushEnabled && hasMaskStrokes ? t("aiRenderMaskPromptLabel") : t("aiRenderPromptLabel")}
          </label>
          <textarea
            id="ai-render-prompt"
            rows={2}
            maxLength={400}
            className="ai-prompt-input"
            value={promptOverride}
            disabled={locked}
            placeholder={brushEnabled ? t("aiRenderMaskPromptPh") : t("aiRenderPromptPh")}
            onChange={(e) => setPromptOverride(e.target.value)}
          />
        </div>

        {locked && (
          <div className="ai-demo-lock-note" role="status">
            {t("aiRenderDemoReadOnly")}
          </div>
        )}

        {err && (
          <div className="chat-error" role="alert">
            {err}
          </div>
        )}

        <label className="ai-bypass-cache-row">
          <input
            type="checkbox"
            checked={bypassCache}
            disabled={busy || locked}
            onChange={(e) => setBypassCache(e.target.checked)}
            data-testid="ai-bypass-cache-toggle"
          />
          <span>{t("aiRenderBypassCacheLabel")}</span>
        </label>

        <button
          type="button"
          className="btn-pill primary ai-render-cta"
          disabled={busy || locked}
          onClick={() => void runRender()}
          data-testid={mode === "virtual_staging" ? "ai-staging-submit" : "ai-render-submit"}
        >
          {busy
            ? t("aiRenderGenerating")
            : mode === "virtual_staging"
              ? t("aiStagingRunBtn")
              : brushEnabled && hasMaskStrokes
                ? t("aiRenderRunInpaintBtn")
                : t("aiRenderRunBtn")}
        </button>

        {/* Virtual Staging Matched Material & Cost Summary */}
        {mode === "virtual_staging" && result?.stagingSummary && (
          <div className="ai-staging-summary" data-testid="ai-staging-summary">
            <div className="row-between">
              <b>{t("aiStagingCostTitle")}</b>
              <span className="chip ok">
                {result.stagingSummary.currency} {result.stagingSummary.estimatedLowLocal.toLocaleString("en")} –{" "}
                {result.stagingSummary.estimatedHighLocal.toLocaleString("en")}
              </span>
            </div>
            <ul className="ai-staging-mat-list">
              {result.stagingSummary.materials.map((m, i) => (
                <li key={i}>
                  <span>
                    <b>{m.category[lang]}</b>
                    <small>{m.spec[lang]}</small>
                  </span>
                  <em>
                    {result.stagingSummary!.currency} {m.estLocal.toLocaleString("en")}
                  </em>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Collapsible Architectural Geometry Prompt Inspector */}
        {promptPreview && (
          <details className="ai-prompt-details">
            <summary>{t("aiRenderPromptInspect")}</summary>
            <p className="muted tiny">
              {promptPreview.roomNameEn} · {promptPreview.roomDimsM.width}m × {promptPreview.roomDimsM.depth}m (
              {promptPreview.roomDimsM.areaM2}m²) · {promptPreview.furnitureCount} items
            </p>
            <code>{promptPreview.prompt}</code>
          </details>
        )}
      </aside>

      {/* Fullscreen Lightbox for Cinematic Comparison & HD PNG Download */}
      {fullscreenOpen && result && (
        <div
          className="ai-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          data-testid="ai-fullscreen-lightbox"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFullscreenOpen(false);
          }}
        >
          <div className="ai-lightbox-card">
            <div className="ai-lightbox-head">
              <div className="ai-render-stage-meta">
                <span className={`chip ${result.mode === "cloud_ai" ? "ok" : "plain"}`}>{resultModeBadgeText}</span>
                <span className="muted tiny">
                  {activeStylePreset.label[lang]} · {(result.elapsedMs / 1000).toFixed(2)}s
                </span>
              </div>
              <div className="ai-render-stage-actions">
                <a
                  className="btn-pill primary small"
                  href={result.afterDataUrl}
                  download={`kanshan-${mode}-${style}.png`}
                >
                  {t("aiRenderDownloadHd")}
                </a>
                <button
                  type="button"
                  className="btn-pill ghost small"
                  onClick={() => setFullscreenOpen(false)}
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="ai-lightbox-body">
              <div
                ref={modalCompareRef}
                className="ai-compare-wrap"
                onPointerDown={(e) => {
                  draggingWipeRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  updateWipeFromClientX(e.clientX, e.currentTarget);
                }}
                onPointerMove={(e) => {
                  if (draggingWipeRef.current) updateWipeFromClientX(e.clientX, e.currentTarget);
                }}
                onPointerUp={() => {
                  draggingWipeRef.current = false;
                }}
                onPointerCancel={() => {
                  draggingWipeRef.current = false;
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={result.afterDataUrl} alt={afterLabel} className="ai-compare-img" draggable={false} />
                <div className="ai-compare-before" style={{ clipPath: `inset(0 ${100 - wipePct}% 0 0)` }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={result.beforeDataUrl} alt={beforeLabel} className="ai-compare-img" draggable={false} />
                </div>
                <div className="ai-compare-divider" style={{ left: `${wipePct}%` }} aria-hidden="true">
                  <span className="ai-compare-handle">⇄</span>
                </div>
                <span className="ai-compare-tag left">{beforeLabel}</span>
                <span className="ai-compare-tag right">{afterLabel}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
