"use client";

// Item #203 + Item #206: Cinematic MiniMax-H3-Image + MiniMax-H3 Whole-House Multi-Room Walkthrough Video Showcase Stage
// rendered inside the Demo Mode (?demo=1) Turn 6 viewport.
// Two smooth, zero-wait beats:
//   Beat A (~3.6s): 3D Original ⇄ MiniMax-H3-Image (1536×896) interactive & animated geometry-locked reveal
//   Beat B (auto):  Real MiniMax-H3 FL2VA Whole-House Walkthrough MP4 auto-playing muted via shared
//                   RoomChapterVideoPlayer (floating synced room pill + clickable room chapter pills +
//                   prominent unmute toggle + Render Studio CTA).
import { useEffect, useRef, useState } from "react";
import {
  WHOLE_HOUSE_SHOWCASE_CHAPTERS,
  type VideoGenerationResult,
  type VideoRoomChapter,
} from "@/lib/home/aiVideoRenderTypes";
import { DEMO_H3_SHOWCASE_ASSETS, type DemoH3ShowcaseStage } from "@/lib/home/demoScript";
import { resolvePublicAssetUrl } from "@/lib/home/assetUrl";
import type { Lang } from "@/lib/home/types";
import { RoomChapterVideoPlayer } from "./RoomChapterVideoPlayer";

type BeatMode = "h3_image" | "h3_video";

type CopyPack = {
  openSourceBadge: string;
  geometryLockBadge: string;
  videoEngineBadge: (rooms: number, durationSec: number) => string;
  tabImage: string;
  tabVideo: string;
  before3dTag: string;
  afterH3Tag: string;
  dragHint: string;
  autoNextHint: (sec: number) => string;
  unmuteCta: string;
  muteCta: string;
  openStudioCta: string;
  openStudioCtaShort: string;
  videoSpecLine: (rooms: number, durationSec: number) => string;
  imageSpecLine: string;
  replayCompareBtn: string;
};

const COPY: Record<Lang, CopyPack> = {
  "zh-Hans": {
    openSourceBadge: "100% 开源模型实拍成片",
    geometryLockBadge: "MiniMax-H3-Image · 100% 锁定 3D 几何",
    videoEngineBadge: (n, d) =>
      n > 1
        ? `MiniMax-H3 首尾帧一镜到底 · ${n} 个空间 · ${d.toFixed(1)}s · 32kHz 立体声`
        : `MiniMax-H3 FL2VA 首尾帧串联 · ${d.toFixed(2)}s · 32kHz 立体声`,
    tabImage: "① 3D ⇄ H3 电影实景图",
    tabVideo: "② 全屋首尾帧漫游视频",
    before3dTag: "3D 原图机位",
    afterH3Tag: "MiniMax-H3-Image 写实图",
    dragHint: "拖动滑杆对比 3D 与电影实景（零畸变、零塑料感）",
    autoNextHint: (s) => `${s}s 后自动播放全屋首尾帧漫游视频`,
    unmuteCta: "🔊 开启 32kHz 立体声环境音",
    muteCta: "🔇 静音环境音（立体声播放中）",
    openStudioCta: "进入全屋实景视频工作台 →",
    openStudioCtaShort: "全屋视频工作台 →",
    videoSpecLine: (n, d) =>
      n > 1
        ? `MiniMax-H3 FL2VA 首尾帧无缝串联（一镜到底）· ${n} 间空间章节 · ${d.toFixed(1)}s · 960×544 @ 24fps · 32kHz 立体声`
        : `MiniMax-H3 FL2VA 首尾帧串联引擎 · 960×544 @ 24fps · ${d.toFixed(2)}s · 32kHz 立体声（工作台一键串联全屋）`,
    imageSpecLine: "MiniMax-H3-Image 6 步写实重渲染 · 1536×896 · 严守原 3D 墙体门窗与家具位置",
    replayCompareBtn: "↺ 对比 3D 原图",
  },
  "zh-Hant": {
    openSourceBadge: "100% 開源模型實拍成片",
    geometryLockBadge: "MiniMax-H3-Image · 100% 鎖定 3D 幾何",
    videoEngineBadge: (n, d) =>
      n > 1
        ? `MiniMax-H3 首尾幀一鏡到底 · ${n} 個空間 · ${d.toFixed(1)}s · 32kHz 立體聲`
        : `MiniMax-H3 FL2VA 首尾幀串聯 · ${d.toFixed(2)}s · 32kHz 立體聲`,
    tabImage: "① 3D ⇄ H3 電影實景圖",
    tabVideo: "② 全屋首尾幀漫遊影片",
    before3dTag: "3D 原圖機位",
    afterH3Tag: "MiniMax-H3-Image 寫實圖",
    dragHint: "拖曳滑桿對比 3D 與電影實景（零畸變、零塑膠感）",
    autoNextHint: (s) => `${s}s 後自動播放全屋首尾幀漫遊影片`,
    unmuteCta: "🔊 開啟 32kHz 立體聲環境音",
    muteCta: "🔇 靜音環境音（立體聲播放中）",
    openStudioCta: "進入全屋實景影片工作台 →",
    openStudioCtaShort: "全屋影片工作台 →",
    videoSpecLine: (n, d) =>
      n > 1
        ? `MiniMax-H3 FL2VA 首尾幀無縫串聯（一鏡到底）· ${n} 間空間章節 · ${d.toFixed(1)}s · 960×544 @ 24fps · 32kHz 立體聲`
        : `MiniMax-H3 FL2VA 首尾幀串聯引擎 · 960×544 @ 24fps · ${d.toFixed(2)}s · 32kHz 立體聲`,
    imageSpecLine: "MiniMax-H3-Image 6 步寫實重渲染 · 1536×896 · 嚴守原 3D 牆體門窗與傢俬位置",
    replayCompareBtn: "↺ 對比 3D 原圖",
  },
  en: {
    openSourceBadge: "100% Open-Source Authentic Output",
    geometryLockBadge: "MiniMax-H3-Image · 100% 3D Geometry Locked",
    videoEngineBadge: (n, d) =>
      n > 1
        ? `MiniMax-H3 FL2VA Chain · ${n} Rooms · ${d.toFixed(1)}s · 32kHz Stereo`
        : `MiniMax-H3 FL2VA Chain · ${d.toFixed(2)}s · 32kHz Stereo`,
    tabImage: "① 3D ⇄ H3 Photoreal Still",
    tabVideo: "② FL2VA Whole-House Chain Video",
    before3dTag: "Original 3D View",
    afterH3Tag: "MiniMax-H3-Image Still",
    dragHint: "Drag slider to compare 3D vs photoreal output (zero geometry drift)",
    autoNextHint: (s) => `Auto-playing seamless FL2VA whole-house video in ${s}s`,
    unmuteCta: "🔊 Enable 32kHz Stereo Audio",
    muteCta: "🔇 Mute Stereo Audio (Playing)",
    openStudioCta: "Open Whole-House Video Studio →",
    openStudioCtaShort: "Video Studio →",
    videoSpecLine: (n, d) =>
      n > 1
        ? `MiniMax-H3 FL2VA First-Last-Frame Seamless Chain · ${n} Room Chapters · ${d.toFixed(1)}s · 960×544 @ 24fps · 32kHz Stereo`
        : `MiniMax-H3 FL2VA Seamless Chain Engine · 960×544 @ 24fps · ${d.toFixed(2)}s · Native 32kHz Stereo`,
    imageSpecLine: "MiniMax-H3-Image 6-Step Photoreal · 1536×896 · Locks every 3D wall, window & furniture item",
    replayCompareBtn: "↺ Compare 3D",
  },
  ja: {
    openSourceBadge: "100% オープンソース実生成",
    geometryLockBadge: "MiniMax-H3-Image · 3D幾何100%ロック",
    videoEngineBadge: (n, d) =>
      n > 1
        ? `MiniMax-H3 FL2VA 一鏡連結 · ${n} 空間 · ${d.toFixed(1)}s · 32kHzステレオ`
        : `MiniMax-H3 FL2VA 首尾連結 · ${d.toFixed(2)}s · 32kHzステレオ`,
    tabImage: "① 3D ⇄ H3 実写パース",
    tabVideo: "② 全室FL2VA一鏡ウォーク動画",
    before3dTag: "3D 原図視点",
    afterH3Tag: "MiniMax-H3-Image 実写",
    dragHint: "スライダーで3D原図と映画品質実写を比較（歪みゼロ）",
    autoNextHint: (s) => `${s}秒後に全室FL2VAシームレス動画を自動再生`,
    unmuteCta: "🔊 32kHz ステレオ環境音をオン",
    muteCta: "🔇 環境音をミュート（再生中）",
    openStudioCta: "全室動画スタジオで試す →",
    openStudioCtaShort: "動画スタジオ →",
    videoSpecLine: (n, d) =>
      n > 1
        ? `MiniMax-H3 FL2VA 首尾フレーム無縫連結（一鏡通し）· ${n}チャプター · ${d.toFixed(1)}s · 960×544 @ 24fps · 32kHzステレオ`
        : `MiniMax-H3 FL2VA 首尾フレーム連結エンジン · 960×544 @ 24fps · ${d.toFixed(2)}s · 32kHzステレオ`,
    imageSpecLine: "MiniMax-H3-Image 6ステップ実写化 · 1536×896 · 全壁・窓・家具座標を厳密固定",
    replayCompareBtn: "↺ 3D比較へ",
  },
};

const BEAT_A_HOLD_MS = 3600;

export function DemoH3ShowcaseStage(props: {
  lang: Lang;
  stage: Exclude<DemoH3ShowcaseStage, "none">;
  onOpenRenderStudio: () => void;
}) {
  const { lang, stage, onOpenRenderStudio } = props;
  const c = COPY[lang];

  const [activeBeat, setActiveBeat] = useState<BeatMode>("h3_image");
  const [userLockedBeat, setUserLockedBeat] = useState(false);
  const [comparePct, setComparePct] = useState(22);
  const [userDragged, setUserDragged] = useState(false);
  const [muted, setMuted] = useState(true);
  const [countdownSec, setCountdownSec] = useState(4);

  // Hydrate live whole-house showcase manifest (auto-switches from fallback to full multi-room MP4 when bundled)
  const [showcaseMedia, setShowcaseMedia] = useState<{
    videoUrl: string;
    posterUrl: string;
    input3dUrl: string;
    durationSec: number;
    chapters: readonly VideoRoomChapter[];
  }>(() => ({
    videoUrl: resolvePublicAssetUrl(DEMO_H3_SHOWCASE_ASSETS.h3VideoUrl),
    posterUrl: resolvePublicAssetUrl(DEMO_H3_SHOWCASE_ASSETS.h3ImageUrl),
    input3dUrl: resolvePublicAssetUrl(DEMO_H3_SHOWCASE_ASSETS.input3dUrl),
    durationSec: DEMO_H3_SHOWCASE_ASSETS.videoDurationSec,
    chapters: DEMO_H3_SHOWCASE_ASSETS.chapters,
  }));

  const mountedAtRef = useRef<number>(Date.now());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const compareBoxRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/render/video", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ showcase: true, mode: "whole_house" }),
    })
      .then((res) => (res.ok ? (res.json() as Promise<VideoGenerationResult>) : null))
      .then((data) => {
        if (!alive || !data?.videoUrl) return;
        setShowcaseMedia({
          videoUrl: resolvePublicAssetUrl(data.videoUrl),
          posterUrl: resolvePublicAssetUrl(data.posterUrl || DEMO_H3_SHOWCASE_ASSETS.h3ImageUrl),
          input3dUrl: resolvePublicAssetUrl(data.input3dUrl || DEMO_H3_SHOWCASE_ASSETS.input3dUrl),
          durationSec: data.durationSec || DEMO_H3_SHOWCASE_ASSETS.videoDurationSec,
          chapters:
            data.chapters && data.chapters.length > 0 ? data.chapters : WHOLE_HOUSE_SHOWCASE_CHAPTERS,
        });
      })
      .catch(() => {
        // Keep static fallback assets silently
      });
    return () => {
      alive = false;
    };
  }, []);

  // Smooth automated reveal sweep on Beat A (22% -> 86% -> 60%) unless user drags or prefers-reduced-motion
  useEffect(() => {
    if (activeBeat !== "h3_image" || userDragged) return;
    const reduced =
      typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    if (reduced) {
      setComparePct(62);
      return;
    }

    let raf = 0;
    const startTs = performance.now();
    const tick = (now: number) => {
      const elapsed = now - startTs;
      if (elapsed < 1800) {
        const t = elapsed / 1800;
        const eased = 1 - Math.pow(1 - t, 3);
        setComparePct(Math.round(18 + eased * 68));
        raf = requestAnimationFrame(tick);
      } else if (elapsed < 2600) {
        const t = (elapsed - 1800) / 800;
        const eased = t * t * (3 - 2 * t);
        setComparePct(Math.round(86 - eased * 26));
        raf = requestAnimationFrame(tick);
      } else {
        setComparePct(60);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeBeat, userDragged]);

  // Automatic transition Beat A -> Beat B once stage reaches "h3_video" and Beat A has had ~3.6s of screen time
  useEffect(() => {
    if (userLockedBeat || activeBeat !== "h3_image" || stage !== "h3_video") return;

    const elapsed = Date.now() - mountedAtRef.current;
    const remaining = Math.max(0, BEAT_A_HOLD_MS - elapsed);
    setCountdownSec(Math.max(1, Math.ceil(remaining / 1000)));

    const countdownInterval = window.setInterval(() => {
      const left = Math.max(0, BEAT_A_HOLD_MS - (Date.now() - mountedAtRef.current));
      setCountdownSec(Math.max(1, Math.ceil(left / 1000)));
    }, 300);

    const switchTimer = window.setTimeout(() => {
      setActiveBeat("h3_video");
    }, remaining);

    return () => {
      window.clearInterval(countdownInterval);
      window.clearTimeout(switchTimer);
    };
  }, [stage, activeBeat, userLockedBeat]);

  // Safety unmount cleanup so audio can never leak after exiting Demo Mode or stepping back
  useEffect(() => {
    return () => {
      const vid = videoRef.current;
      if (vid) {
        vid.pause();
        vid.muted = true;
        try {
          vid.currentTime = 0;
        } catch {}
      }
    };
  }, []);

  const updateCompareFromClientX = (clientX: number) => {
    const box = compareBoxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setUserDragged(true);
    setComparePct(Math.max(5, Math.min(95, Math.round(pct))));
  };

  const handleSelectBeat = (beat: BeatMode) => {
    setUserLockedBeat(true);
    if (beat === "h3_image" && videoRef.current) {
      videoRef.current.pause();
      videoRef.current.muted = true;
    }
    setActiveBeat(beat);
  };

  const chapterCount = showcaseMedia.chapters.length;

  return (
    <section
      className="demo-h3-stage"
      data-testid="demo-h3-showcase-stage"
      data-demo-target="h3-showcase-stage"
      data-h3-beat={activeBeat}
      aria-label={c.geometryLockBadge}
    >
      {/* Top Cinema Header: Engine Badge + 2-Stage Switcher */}
      <header className="demo-h3-head">
        <div className="demo-h3-badges">
          <span className="demo-h3-pill primary" data-testid="demo-h3-engine-badge">
            <span className="demo-h3-live-dot" aria-hidden="true" />
            {activeBeat === "h3_image"
              ? c.geometryLockBadge
              : c.videoEngineBadge(chapterCount, showcaseMedia.durationSec)}
          </span>
          <span className="demo-h3-pill subtle">{c.openSourceBadge}</span>
        </div>

        <div className="demo-h3-tabs" role="tablist" aria-label="MiniMax-H3 Showcase Stages">
          <button
            type="button"
            role="tab"
            aria-selected={activeBeat === "h3_image"}
            className={`demo-h3-tab${activeBeat === "h3_image" ? " active" : ""}`}
            data-testid="demo-h3-tab-image"
            onClick={() => handleSelectBeat("h3_image")}
          >
            {c.tabImage}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeBeat === "h3_video"}
            className={`demo-h3-tab${activeBeat === "h3_video" ? " active" : ""}`}
            data-testid="demo-h3-tab-video"
            onClick={() => handleSelectBeat("h3_video")}
          >
            {c.tabVideo}
          </button>
        </div>
      </header>

      {/* Main 16:9 Cinema Frame */}
      <div className="demo-h3-viewport">
        {activeBeat === "h3_image" ? (
          <div
            ref={compareBoxRef}
            className="demo-h3-compare"
            data-testid="demo-h3-image-compare"
            onPointerDown={(e) => {
              draggingRef.current = true;
              (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
              updateCompareFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              updateCompareFromClientX(e.clientX);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
            onPointerCancel={() => {
              draggingRef.current = false;
            }}
          >
            {/* Base layer: Original 3D Living Room View */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={showcaseMedia.input3dUrl}
              alt={c.before3dTag}
              className="demo-h3-media-img"
              draggable={false}
            />

            {/* Top clipped layer: MiniMax-H3-Image Photoreal Render */}
            <div
              className="demo-h3-after-clip"
              style={{ clipPath: `inset(0 ${100 - comparePct}% 0 0)` }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={showcaseMedia.posterUrl}
                alt={c.afterH3Tag}
                className="demo-h3-media-img"
                draggable={false}
              />
            </div>

            {/* Laser Wipe Divider */}
            <div
              className="demo-h3-divider"
              style={{ left: `${comparePct}%` }}
              aria-hidden="true"
            >
              <span className="demo-h3-divider-knob">⇄</span>
            </div>

            {/* Corner Tags */}
            <span className="demo-h3-corner-tag left" data-testid="demo-h3-after-tag">
              ✦ {c.afterH3Tag}
            </span>
            <span className="demo-h3-corner-tag right" data-testid="demo-h3-before-tag">
              {c.before3dTag}
            </span>

            {/* Bottom Floating Hint inside Compare Frame */}
            <div className="demo-h3-compare-hint">
              <span>{c.dragHint}</span>
              {!userLockedBeat && stage === "h3_video" && (
                <span className="demo-h3-countdown" data-testid="demo-h3-auto-countdown">
                  {c.autoNextHint(countdownSec)}
                </span>
              )}
            </div>
          </div>
        ) : (
          <RoomChapterVideoPlayer
            src={showcaseMedia.videoUrl}
            poster={showcaseMedia.posterUrl}
            chapters={showcaseMedia.chapters}
            lang={lang}
            muted={muted}
            onMutedChange={setMuted}
            autoPlay
            loop
            showAudioOverlayButton
            unmuteLabel={c.unmuteCta}
            muteLabel={c.muteCta}
            wrapClassName="demo-h3-video-wrap"
            videoClassName="demo-h3-video-el"
            wrapTestId="demo-h3-video-wrap"
            videoTestId="demo-h3-video-player"
            audioToggleTestId="demo-h3-audio-toggle"
            chaptersTestId="demo-h3-chapter-pills"
            pillTestId="demo-h3-current-chapter-pill"
            videoRefExternal={videoRef}
          />
        )}
      </div>

      {/* Footer Spec + Action Controls */}
      <footer className="demo-h3-foot">
        <span className="demo-h3-spec">
          {activeBeat === "h3_image"
            ? c.imageSpecLine
            : c.videoSpecLine(chapterCount, showcaseMedia.durationSec)}
        </span>

        <div className="demo-h3-foot-actions">
          {activeBeat === "h3_video" && (
            <button
              type="button"
              className="demo-h3-btn ghost"
              data-testid="demo-h3-replay-compare"
              onClick={() => handleSelectBeat("h3_image")}
            >
              {c.replayCompareBtn}
            </button>
          )}
          <button
            type="button"
            className="demo-h3-btn primary"
            data-testid="demo-h3-open-render-studio"
            onClick={onOpenRenderStudio}
          >
            <span className="demo-h3-btn-label-full">🎬 {c.openStudioCta}</span>
            <span className="demo-h3-btn-label-short">🎬 {c.openStudioCtaShort}</span>
          </button>
        </div>
      </footer>
    </section>
  );
}
