"use client";

// Item #206: Interactive 4-language Room Chapter Video Player shared by AiVideoRenderPanel & DemoH3ShowcaseStage.
// Syncs `<video onTimeUpdate>` with a floating Current Room Pill (e.g. `📍 2/4 主卧 · Master Bedroom`)
// and clickable Room Chapter Pills underneath for instant chapter seeking, plus optional top-right audio toggle.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  findActiveChapterIndex,
  formatChapterBadgeText,
  getLocalizedChapterName,
  type VideoRoomChapter,
} from "@/lib/home/aiVideoRenderTypes";
import type { Lang } from "@/lib/home/types";
import { resolvePublicAssetUrl } from "@/lib/home/assetUrl";

const CHAPTER_NAV_ARIA: Record<Lang, string> = {
  "zh-Hans": "全屋空间章节跳转",
  "zh-Hant": "全屋空間章節跳轉",
  en: "Whole-House Room Chapters",
  ja: "全室チャプター切替",
};

export function RoomChapterVideoPlayer(props: {
  src: string;
  poster?: string;
  chapters?: readonly VideoRoomChapter[];
  lang: Lang;
  muted?: boolean;
  onMutedChange?: (muted: boolean) => void;
  autoPlay?: boolean;
  loop?: boolean;
  showAudioOverlayButton?: boolean;
  unmuteLabel?: string;
  muteLabel?: string;
  videoClassName?: string;
  wrapClassName?: string;
  videoTestId?: string;
  wrapTestId?: string;
  audioToggleTestId?: string;
  chaptersTestId?: string;
  pillTestId?: string;
  videoRefExternal?: React.MutableRefObject<HTMLVideoElement | null>;
}) {
  const {
    src,
    poster,
    chapters = [],
    lang,
    muted = false,
    onMutedChange,
    autoPlay = false,
    loop = true,
    showAudioOverlayButton = false,
    unmuteLabel,
    muteLabel,
    videoClassName = "ai-video-player",
    wrapClassName = "ai-video-player-wrap",
    videoTestId = "ai-h3-video-player",
    wrapTestId = "ai-video-player-wrap",
    audioToggleTestId = "room-chapter-audio-toggle",
    chaptersTestId = "room-chapter-pills",
    pillTestId = "room-chapter-current-pill",
    videoRefExternal,
  } = props;

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const [activeIdx, setActiveIdx] = useState<number>(chapters.length > 0 ? 0 : -1);

  const assignRef = useCallback(
    (el: HTMLVideoElement | null) => {
      localVideoRef.current = el;
      if (videoRefExternal) {
        videoRefExternal.current = el;
      }
    },
    [videoRefExternal],
  );

  // Sync activeIdx when chapters list changes
  useEffect(() => {
    const vid = localVideoRef.current;
    if (!chapters.length) {
      setActiveIdx(-1);
      return;
    }
    const idx = findActiveChapterIndex(chapters, vid?.currentTime ?? 0);
    setActiveIdx(idx >= 0 ? idx : 0);
  }, [chapters, src]);

  // Keep DOM muted state synced
  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.muted = muted;
    }
  }, [muted]);

  // Safe autoplay helper when autoPlay=true
  useEffect(() => {
    const vid = localVideoRef.current;
    if (!autoPlay || !vid) return;
    vid.muted = muted;
    const p = vid.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        if (localVideoRef.current) {
          localVideoRef.current.muted = true;
          onMutedChange?.(true);
          localVideoRef.current.play().catch(() => {});
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlay, src]);

  const handleTimeSync = useCallback(() => {
    if (!chapters.length) return;
    const vid = localVideoRef.current;
    if (!vid) return;
    const nextIdx = findActiveChapterIndex(chapters, vid.currentTime);
    if (nextIdx >= 0) {
      setActiveIdx((prev) => (prev === nextIdx ? prev : nextIdx));
    }
  }, [chapters]);

  const handleSeekChapter = useCallback(
    (index: number) => {
      const ch = chapters[index];
      if (!ch) return;
      setActiveIdx(index);
      const vid = localVideoRef.current;
      if (!vid) return;
      try {
        const maxSeek = Number.isFinite(vid.duration) && vid.duration > 0 ? Math.max(0, vid.duration - 0.1) : ch.startSec;
        vid.currentTime = Math.min(ch.startSec, maxSeek);
      } catch {
        // ignore seek error before metadata loads
      }
      if (vid.paused) {
        vid.play().catch(() => {});
      }
    },
    [chapters],
  );

  const handleAudioToggle = () => {
    const next = !muted;
    onMutedChange?.(next);
    const vid = localVideoRef.current;
    if (vid) {
      vid.muted = next;
      if (!next && vid.paused) {
        vid.play().catch(() => {});
      }
    }
  };

  const activeChapter = activeIdx >= 0 && activeIdx < chapters.length ? chapters[activeIdx] : null;

  const resolvedSrc = resolvePublicAssetUrl(src);
  const resolvedPoster = poster ? resolvePublicAssetUrl(poster) : undefined;

  return (
    <div className="room-chapter-player-shell">
      <div className={`${wrapClassName} room-chapter-video-frame`} data-testid={wrapTestId}>
        <video
          ref={assignRef}
          key={resolvedSrc}
          src={resolvedSrc}
          poster={resolvedPoster}
          crossOrigin="anonymous"
          autoPlay={autoPlay}
          controls
          playsInline
          loop={loop}
          muted={muted}
          preload="auto"
          className={videoClassName}
          data-testid={videoTestId}
          onTimeUpdate={handleTimeSync}
          onSeeked={handleTimeSync}
          onLoadedMetadata={handleTimeSync}
        />

        {activeChapter && (
          <div className="room-chapter-floating-pill" data-testid={pillTestId} aria-live="polite">
            <span aria-hidden="true">📍</span>
            <span>{formatChapterBadgeText(activeChapter, activeIdx, chapters.length, lang)}</span>
          </div>
        )}

        {showAudioOverlayButton && (
          <button
            type="button"
            className={`demo-h3-audio-btn${muted ? " is-muted" : " is-live"}`}
            data-testid={audioToggleTestId}
            onClick={handleAudioToggle}
          >
            {muted ? unmuteLabel : muteLabel}
          </button>
        )}
      </div>

      {chapters.length > 0 && (
        <nav
          className="room-chapter-bar"
          aria-label={CHAPTER_NAV_ARIA[lang]}
          data-testid={chaptersTestId}
        >
          {chapters.map((ch, idx) => {
            const isActive = idx === activeIdx;
            return (
              <button
                key={`${ch.id}-${idx}`}
                type="button"
                className={`room-chapter-pill${isActive ? " active" : ""}`}
                aria-current={isActive ? "true" : undefined}
                data-chapter-id={ch.id}
                data-chapter-index={idx}
                data-testid={`room-chapter-pill-${idx}`}
                onClick={() => handleSeekChapter(idx)}
              >
                <span className="room-chapter-pill-num">{idx + 1}</span>
                <span className="room-chapter-pill-name">{getLocalizedChapterName(ch, lang)}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
