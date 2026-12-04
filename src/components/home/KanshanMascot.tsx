"use client";

// Animated Zhihu Arctic Fox Mascot「刘看山 · AI 家装设计师」
// Crisp studio-grade vector craft: snow-white fur with ice-blue shading,
// upright pointed fox ears (subtle twitch), expressive blinking eyes with catchlights,
// Zhihu-Blue (#0066FF) designer scarf stamped with a mini white「山」mark,
// fluffy swaying tail, and interactive hover/click cheerful wave!
import { useId, useState } from "react";

export type MascotVariant = "hero" | "avatar" | "guide";
export type MascotMood = "idle" | "working" | "wave" | "excited";

export function KanshanMascot({
  variant = "hero",
  mood = "idle",
  size,
  interactive = false,
  className,
  alt,
  onInteract,
}: {
  variant?: MascotVariant;
  mood?: MascotMood;
  size?: number;
  interactive?: boolean;
  className?: string;
  alt?: string;
  onInteract?: () => void;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [bursting, setBursting] = useState(false);

  const resolvedSize = size ?? (variant === "hero" ? 136 : variant === "guide" ? 86 : 40);

  const triggerCheer = () => {
    if (!interactive) return;
    setBursting(true);
    onInteract?.();
    window.setTimeout(() => setBursting(false), 950);
  };

  const cls = [
    "ks-fox-mascot",
    `ks-fox--${variant}`,
    `ks-fox-mood-${mood}`,
    interactive ? "is-interactive" : "",
    bursting ? "is-bursting" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  if (variant === "avatar") {
    const bgId = `fox-av-bg-${uid}`;
    const furId = `fox-av-fur-${uid}`;
    const earId = `fox-av-ear-${uid}`;
    const scarfId = `fox-av-scarf-${uid}`;
    const ringId = `fox-av-ring-${uid}`;

    return (
      <span
        className={cls}
        style={{ width: resolvedSize, height: resolvedSize }}
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
        onClick={interactive ? triggerCheer : undefined}
      >
        <svg
          width={resolvedSize}
          height={resolvedSize}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={bgId} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#EFF6FF" />
              <stop offset="55%" stopColor="#DBEAFE" />
              <stop offset="100%" stopColor="#BFDBFE" />
            </linearGradient>
            <linearGradient id={furId} x1="32" y1="14" x2="32" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="72%" stopColor="#F8FBFF" />
              <stop offset="100%" stopColor="#E6F0FF" />
            </linearGradient>
            <linearGradient id={earId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#BFDBFE" stopOpacity="0.95" />
            </linearGradient>
            <linearGradient id={scarfId} x1="14" y1="48" x2="50" y2="62" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#0066FF" />
              <stop offset="100%" stopColor="#1D4ED8" />
            </linearGradient>
            <linearGradient id={ringId} x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#0066FF" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#60A5FA" stopOpacity="0.18" />
            </linearGradient>
            <clipPath id={`fox-av-clip-${uid}`}>
              <rect x="2" y="2" width="60" height="60" rx="16" />
            </clipPath>
          </defs>

          {/* Crisp sky-blue studio squircle frame */}
          <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
          <circle cx="16" cy="14" r="14" fill="#FFFFFF" fillOpacity="0.42" />

          <g clipPath={`url(#fox-av-clip-${uid})`}>
            {/* Working pulse halo */}
            {mood === "working" && (
              <circle className="ks-fox-work-ring" cx="32" cy="34" r="24" stroke="#0066FF" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.55" />
            )}

            <g className="ks-fox-head-group">
              {/* Left pointed Arctic Fox ear */}
              <path
                d="M15.5 29.5 C12.5 20.5 13.8 11.2 16.5 9.2 C19.5 7.0 25.5 13.5 27.6 19.6 Z"
                fill={`url(#${furId})`}
                stroke="#1E293B"
                strokeWidth="1.7"
                strokeLinejoin="round"
              />
              <path
                d="M17.2 25.2 C15.8 19.6 16.4 14.2 17.8 13.1 C19.4 11.9 22.8 16.0 24.2 20.4 Z"
                fill={`url(#${earId})`}
              />

              {/* Right pointed Arctic Fox ear (subtle twitch) */}
              <g className="ks-fox-ear-right">
                <path
                  d="M48.5 29.5 C51.5 20.5 50.2 11.2 47.5 9.2 C44.5 7.0 38.5 13.5 36.4 19.6 Z"
                  fill={`url(#${furId})`}
                  stroke="#1E293B"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                />
                <path
                  d="M46.8 25.2 C48.2 19.6 47.6 14.2 46.2 13.1 C44.6 11.9 41.2 16.0 39.8 20.4 Z"
                  fill={`url(#${earId})`}
                />
              </g>

              {/* Soft snow-white sculpted fox head with fluffy cheek tufts */}
              <path
                d="M12.8 35.8 C12.2 25.4 20.2 18.2 32 18.2 C43.8 18.2 51.8 25.4 51.2 35.8 C50.8 41.6 45.6 47.8 32 49.4 C18.4 47.8 13.2 41.6 12.8 35.8 Z"
                fill={`url(#${furId})`}
                stroke="#1E293B"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
              {/* Cheek fur tufts */}
              <path d="M13.3 36.2 C10.4 37.5 11.0 41.2 14.8 41.4" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M50.7 36.2 C53.6 37.5 53.0 41.2 49.2 41.4" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              {/* Subtle forehead crown tuft */}
              <path d="M29.5 18.4 C31.0 15.8 33.4 15.6 34.4 18.4" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />

              {/* Soft rosy-sky cheek blush */}
              <ellipse cx="20.4" cy="39.2" rx="3.4" ry="1.9" fill="#93C5FD" fillOpacity="0.45" />
              <ellipse cx="43.6" cy="39.2" rx="3.4" ry="1.9" fill="#93C5FD" fillOpacity="0.45" />

              {/* Expressive blinking eyes with crisp white catchlights */}
              <g className="ks-fox-eyes">
                <ellipse cx="24.2" cy="33.4" rx="2.75" ry="3.35" fill="#0F172A" />
                <circle cx="23.2" cy="32.1" r="1.15" fill="#FFFFFF" />
                <circle cx="25.2" cy="34.5" r="0.55" fill="#FFFFFF" fillOpacity="0.85" />

                <ellipse cx="39.8" cy="33.4" rx="2.75" ry="3.35" fill="#0F172A" />
                <circle cx="38.8" cy="32.1" r="1.15" fill="#FFFFFF" />
                <circle cx="40.8" cy="34.5" r="0.55" fill="#FFFFFF" fillOpacity="0.85" />
              </g>

              {/* Cute dark-navy button nose + gentle warm smile */}
              <path d="M29.7 38.4 C29.7 37.4 34.3 37.4 34.3 38.4 C34.3 39.6 32.8 40.8 32 40.8 C31.2 40.8 29.7 39.6 29.7 38.4 Z" fill="#0F172A" />
              <ellipse cx="31.4" cy="38.3" rx="0.8" ry="0.45" fill="#FFFFFF" fillOpacity="0.6" />
              <path d="M28.6 42.3 Q30.3 44.1 32 42.3 Q33.7 44.1 35.4 42.3" stroke="#1E293B" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </g>

            {/* Iconic Zhihu-Blue designer scarf collar with mini white「山」emblem */}
            <path
              d="M14 50.5 C19.5 46.8 44.5 46.8 50 50.5 L54 63 L10 63 Z"
              fill={`url(#${scarfId})`}
              stroke="#1E3A8A"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path d="M18 50.4 C25 53.2 39 53.2 46 50.4" stroke="#60A5FA" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
            {/* Mini white 「山」 emblem stamped on scarf center */}
            <path
              d="M27.4 55.0 L28.4 54.0 L29.3 55.0 L29.3 57.6 L31.0 57.6 L31.0 52.8 L32.0 51.8 L33.0 52.8 L33.0 57.6 L34.7 57.6 L34.7 55.0 L35.6 54.0 L36.6 55.0 L36.6 59.0 L27.4 59.0 Z"
              fill="#FFFFFF"
            />
          </g>

          {/* Outer refined border */}
          <rect x="2" y="2" width="60" height="60" rx="16" stroke={`url(#${ringId})`} strokeWidth="1.5" />
        </svg>
      </span>
    );
  }

  if (variant === "guide") {
    const furId = `fox-gd-fur-${uid}`;
    const shadowId = `fox-gd-shade-${uid}`;
    const earId = `fox-gd-ear-${uid}`;
    const scarfId = `fox-gd-scarf-${uid}`;

    return (
      <span
        className={cls}
        style={{ width: resolvedSize, height: resolvedSize }}
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
        onClick={interactive ? triggerCheer : undefined}
      >
        <svg
          width={resolvedSize}
          height={resolvedSize}
          viewBox="0 0 120 120"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={furId} x1="60" y1="12" x2="60" y2="108" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="72%" stopColor="#F8FBFF" />
              <stop offset="100%" stopColor="#E4EFFF" />
            </linearGradient>
            <linearGradient id={shadowId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#DBEAFE" />
              <stop offset="100%" stopColor="#BFDBFE" />
            </linearGradient>
            <linearGradient id={earId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#DBEAFE" />
            </linearGradient>
            <linearGradient id={scarfId} x1="30" y1="68" x2="90" y2="96" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#0066FF" />
              <stop offset="55%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#1D4ED8" />
            </linearGradient>
          </defs>

          {/* Soft floor shadow */}
          <ellipse className="ks-fox-shadow" cx="60" cy="111" rx="28" ry="5" fill="#94A3B8" fillOpacity="0.22" />

          <g className="ks-fox-body-float">
            {/* Fluffy Arctic Fox tail behind */}
            <g className="ks-fox-tail">
              <path
                d="M36 92 C14 91 8 73 16 61 C22 53 33 56 36 66 C39 74 36 82 42 86 Z"
                fill={`url(#${furId})`}
                stroke="#1E293B"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path d="M16 61 C21 57 27 60 28 66 C23 66 18 69 14 67 C14 64 15 62 16 61 Z" fill={`url(#${shadowId})`} />
            </g>

            {/* Torso */}
            <path
              d="M36 74 C34 94 42 106 60 106 C78 106 86 94 84 74 C82 65 38 65 36 74 Z"
              fill={`url(#${furId})`}
              stroke="#1E293B"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <ellipse cx="60" cy="91" rx="14" ry="11" fill="#EFF6FF" />

            {/* Waving right paw */}
            <g className="ks-fox-paw-wave">
              <path
                d="M80 78 C91 74 100 63 97 56 C94 50 86 55 83 64 L78 72 Z"
                fill="#FFFFFF"
                stroke="#1E293B"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="93" cy="59" r="1.4" fill="#93C5FD" />
            </g>

            {/* Left resting paw */}
            <path
              d="M39 78 C32 84 31 92 37 94 C42 95 46 89 45 83"
              fill="#FFFFFF"
              stroke="#1E293B"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Zhihu-Blue designer scarf + mini 「山」 badge */}
            <path
              d="M36 69 C46 75 74 75 84 69 C87 74 86 80 80 82 C70 85 50 85 40 82 C34 80 33 74 36 69 Z"
              fill={`url(#${scarfId})`}
              stroke="#1E3A8A"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path
              d="M66 78 L75 77 L79 94 C79.5 96.2 77.6 97.6 75.5 96.8 L67.5 93.8 Z"
              fill="#0066FF"
              stroke="#1E3A8A"
              strokeWidth="1.7"
              strokeLinejoin="round"
            />
            {/* Mini white 「山」 badge on scarf knot */}
            <rect x="53.5" y="72.5" width="13" height="12" rx="3.5" fill="#1D4ED8" stroke="#93C5FD" strokeWidth="1" />
            <path
              d="M56.4 78.2 L57.2 77.3 L57.9 78.2 L57.9 80.5 L59.3 80.5 L59.3 76.2 L60.0 75.3 L60.7 76.2 L60.7 80.5 L62.1 80.5 L62.1 78.2 L62.8 77.3 L63.6 78.2 L63.6 81.8 L56.4 81.8 Z"
              fill="#FFFFFF"
            />

            {/* Fox Head */}
            <g className="ks-fox-head-group">
              <path
                d="M35 45 C29 31 31 16 36 13 C41 10 50 20 53 30 Z"
                fill={`url(#${furId})`}
                stroke="#1E293B"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path d="M37 39 C35 30 36 21 38 19 C41 17 46 24 48 31 Z" fill={`url(#${earId})`} />

              <g className="ks-fox-ear-right">
                <path
                  d="M85 45 C91 31 89 16 84 13 C79 10 70 20 67 30 Z"
                  fill={`url(#${furId})`}
                  stroke="#1E293B"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <path d="M83 39 C85 30 84 21 82 19 C79 17 74 24 72 31 Z" fill={`url(#${earId})`} />
              </g>

              <path
                d="M30 51 C29 36 42 26 60 26 C78 26 91 36 90 51 C89 62 79 71 60 72.5 C41 71 31 62 30 51 Z"
                fill={`url(#${furId})`}
                stroke="#1E293B"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path d="M30.5 52 C25.5 54 26.5 60 33 60" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M89.5 52 C94.5 54 93.5 60 87 60" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />

              <ellipse cx="42.5" cy="57" rx="5.2" ry="2.8" fill="#93C5FD" fillOpacity="0.44" />
              <ellipse cx="77.5" cy="57" rx="5.2" ry="2.8" fill="#93C5FD" fillOpacity="0.44" />

              <g className="ks-fox-eyes">
                <ellipse cx="48" cy="49" rx="3.9" ry="4.7" fill="#0F172A" />
                <circle cx="46.6" cy="47.2" r="1.6" fill="#FFFFFF" />
                <circle cx="49.5" cy="50.5" r="0.8" fill="#FFFFFF" fillOpacity="0.85" />

                <ellipse cx="72" cy="49" rx="3.9" ry="4.7" fill="#0F172A" />
                <circle cx="70.6" cy="47.2" r="1.6" fill="#FFFFFF" />
                <circle cx="73.5" cy="50.5" r="0.8" fill="#FFFFFF" fillOpacity="0.85" />
              </g>

              <path d="M56.5 56 C56.5 54.6 63.5 54.6 63.5 56 C63.5 57.7 61.3 59.5 60 59.5 C58.7 59.5 56.5 57.7 56.5 56 Z" fill="#0F172A" />
              <ellipse cx="59.1" cy="55.9" rx="1.2" ry="0.65" fill="#FFFFFF" fillOpacity="0.65" />
              <path d="M54.6 61.8 Q57.3 64.5 60 61.8 Q62.7 64.5 65.4 61.8" stroke="#1E293B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
            </g>

            {/* Sparkle accent */}
            <path
              className="ks-fox-sparkle"
              d="M104 28 L106 33 L111 35 L106 37 L104 42 L102 37 L97 35 L102 33 Z"
              fill="#0066FF"
            />
          </g>
        </svg>
      </span>
    );
  }

  // Hero full-craft interactive Arctic Fox AI Home Designer (holding glowing 3D house blueprint)
  const furGrad = `fox-hero-fur-${uid}`;
  const bellyGrad = `fox-hero-belly-${uid}`;
  const earGrad = `fox-hero-ear-${uid}`;
  const scarfGrad = `fox-hero-scarf-${uid}`;
  const holoGrad = `fox-hero-holo-${uid}`;
  const glowGrad = `fox-hero-glow-${uid}`;

  return (
    <button
      type="button"
      className={cls}
      style={{ width: resolvedSize, height: Math.round(resolvedSize * 1.05) }}
      aria-label={alt || "看山吉祥物 · 点击互动"}
      onClick={triggerCheer}
    >
      <svg
        width={resolvedSize}
        height={Math.round(resolvedSize * 1.05)}
        viewBox="0 0 180 190"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={furGrad} x1="92" y1="18" x2="92" y2="162" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="68%" stopColor="#F8FBFF" />
            <stop offset="100%" stopColor="#E1EEFF" />
          </linearGradient>
          <linearGradient id={bellyGrad} x1="92" y1="108" x2="92" y2="160" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F8FBFF" />
            <stop offset="100%" stopColor="#DBEAFE" />
          </linearGradient>
          <linearGradient id={earGrad} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#DBEAFE" />
          </linearGradient>
          <linearGradient id={scarfGrad} x1="54" y1="98" x2="132" y2="130" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0066FF" />
            <stop offset="55%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
          <linearGradient id={holoGrad} x1="18" y1="88" x2="62" y2="132" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="55%" stopColor="#0066FF" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
          <radialGradient id={glowGrad} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#0066FF" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0066FF" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Ambient cool studio halo behind mascot */}
        <circle cx="92" cy="96" r="72" fill={`url(#${glowGrad})`} />

        {/* Grounded breathing shadow */}
        <ellipse className="ks-fox-shadow" cx="92" cy="176" rx="44" ry="8" fill="#64748B" fillOpacity="0.2" />

        <g className="ks-fox-body-float">
          {/* Fluffy Arctic Fox tail curling out to the left */}
          <g className="ks-fox-tail">
            <path
              d="M64 148 C34 152 16 130 22 108 C27 91 44 89 53 102 C60 112 56 128 67 136 Z"
              fill={`url(#${furGrad})`}
              stroke="#1E293B"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            {/* Fluffy white tail tip highlight */}
            <path
              d="M22 108 C25 97 35 94 42 99 C35 103 31 110 23 114 C22 112 22 110 22 108 Z"
              fill="#DBEAFE"
              opacity="0.7"
            />
            <path d="M35 128 C41 134 50 137 59 138" stroke="#CBD8EE" strokeWidth="2.2" strokeLinecap="round" />
          </g>

          {/* Rounded seated Arctic Fox body */}
          <path
            d="M58 106 C54 136 64 162 92 162 C120 162 130 136 126 106 C122 94 62 94 58 106 Z"
            fill={`url(#${furGrad})`}
            stroke="#1E293B"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* Soft snow-blue belly patch */}
          <ellipse cx="92" cy="136" rx="20" ry="18" fill={`url(#${bellyGrad})`} />

          {/* Seated little fox feet */}
          <ellipse cx="75" cy="161" rx="11.5" ry="6.2" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2.3" />
          <ellipse cx="109" cy="161" rx="11.5" ry="6.2" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2.3" />
          <path d="M72 161 H78 M106 161 H112" stroke="#93C5FD" strokeWidth="1.6" strokeLinecap="round" />

          {/* Right paw raised in a cheerful wave */}
          <g className="ks-fox-paw-wave">
            <path
              d="M122 114 C138 108 153 92 149 81 C145 72 133 78 128 91 L120 104 Z"
              fill="#FFFFFF"
              stroke="#1E293B"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Cute paw pad dots */}
            <circle cx="143" cy="85" r="2.2" fill="#93C5FD" />
            <circle cx="139" cy="82" r="1.2" fill="#BFDBFE" />
            <circle cx="145" cy="89" r="1.2" fill="#BFDBFE" />
            {/* Cheerful wave motion arcs */}
            <path className="ks-fox-wave-arc" d="M155 77 C160 82 161 88 157 94" stroke="#0066FF" strokeWidth="2" strokeLinecap="round" opacity="0.65" />
            <path className="ks-fox-wave-arc" d="M161 73 C167 80 168 89 163 97" stroke="#60A5FA" strokeWidth="1.7" strokeLinecap="round" opacity="0.45" />
          </g>

          {/* Left paw holding a glowing 3D holographic house blueprint cube */}
          <g className="ks-fox-holo">
            {/* Soft blueprint glow */}
            <circle cx="44" cy="108" r="22" fill="#38BDF8" fillOpacity="0.16" />
            {/* Isometric 3D House Blueprint Card */}
            <g transform="translate(24, 86)">
              <rect x="2" y="4" width="36" height="36" rx="10" fill="#FFFFFF" fillOpacity="0.94" stroke="#0066FF" strokeWidth="1.8" />
              {/* Mini isometric 3D house wireframe */}
              <path d="M20 11 L31 17.5 L20 24 L9 17.5 Z" fill="#EFF6FF" stroke="#0066FF" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="M9 17.5 V28.5 L20 35 V24" fill="#DBEAFE" stroke="#0066FF" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="M31 17.5 V28.5 L20 35 V24" fill={`url(#${holoGrad})`} fillOpacity="0.24" stroke="#1D4ED8" strokeWidth="1.5" strokeLinejoin="round" />
              {/* Tiny glowing roof ridge point */}
              <circle cx="20" cy="11" r="2" fill="#0066FF" />
            </g>
          </g>

          {/* Left paw holding the blueprint */}
          <path
            d="M62 118 C52 120 46 125 49 131 C52 136 62 133 67 127"
            fill="#FFFFFF"
            stroke="#1E293B"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Signature Zhihu-Blue (#0066FF) Designer Scarf + mini white 「山」 badge */}
          <path
            d="M57 98 C72 108 112 108 127 98 C131 105 129 114 121 117 C106 122 78 122 63 117 C55 114 53 105 57 98 Z"
            fill={`url(#${scarfGrad})`}
            stroke="#1E3A8A"
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
          {/* Flowing scarf tail */}
          <path
            d="M101 112 L114 110 L120 138 C120.7 141.2 117.8 143.6 114.8 142.4 L103 137.5 Z"
            fill="#0066FF"
            stroke="#1E3A8A"
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
          <path d="M105 133 L117 137" stroke="#93C5FD" strokeWidth="1.6" strokeLinecap="round" />
          {/* Crisp Zhihu-Blue 「山」 badge pinned on scarf center */}
          <rect x="81.5" y="102.5" width="21" height="19" rx="5.5" fill="#1D4ED8" stroke="#93C5FD" strokeWidth="1.3" />
          <path
            d="M86.2 111.4 L87.5 110.0 L88.7 111.3 L88.7 115.2 L90.8 115.2 L90.8 107.8 L92.0 106.4 L93.2 107.8 L93.2 115.2 L95.3 115.2 L95.3 111.3 L96.5 110.0 L97.8 111.4 L97.8 117.4 L86.2 117.4 Z"
            fill="#FFFFFF"
          />

          {/* Sculpted Arctic Fox Head */}
          <g className="ks-fox-head-group">
            {/* Left upright pointed ear */}
            <path
              d="M54 64 C45 43 48 21 56 17 C64 13 77 27 81 42 Z"
              fill={`url(#${furGrad})`}
              stroke="#1E293B"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <path
              d="M57.5 55 C54 42 55 29 59 26.5 C63 24 70.5 34 73.5 44 Z"
              fill={`url(#${earGrad})`}
            />

            {/* Right upright pointed ear (twitches gently & perks on hover!) */}
            <g className="ks-fox-ear-right">
              <path
                d="M130 64 C139 43 136 21 128 17 C120 13 107 27 103 42 Z"
                fill={`url(#${furGrad})`}
                stroke="#1E293B"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              <path
                d="M126.5 55 C130 42 129 29 125 26.5 C121 24 113.5 34 110.5 44 Z"
                fill={`url(#${earGrad})`}
              />
            </g>

            {/* Main fox face silhouette with soft fluffy cheeks */}
            <path
              d="M46 73 C45 50 64 36 92 36 C120 36 139 50 138 73 C137 89 121 102 92 104.5 C63 102 47 89 46 73 Z"
              fill={`url(#${furGrad})`}
              stroke="#1E293B"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            {/* Fluffy side cheek tufts */}
            <path d="M47 75 C39 78 40 87 50 87.5" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M137 75 C145 78 144 87 134 87.5" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            {/* Forehead crown hair tuft */}
            <path d="M87 36.4 C89.5 31 94 30.8 96.2 36.2" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            {/* Soft cool shading under muzzle */}
            <path d="M64 94 C74 100 110 100 120 94" stroke="#DBEAFE" strokeWidth="3.5" strokeLinecap="round" opacity="0.7" />

            {/* Soft sky-blush cheeks */}
            <ellipse cx="64.5" cy="82.5" rx="7.8" ry="4.1" fill="#93C5FD" fillOpacity="0.44" />
            <ellipse cx="119.5" cy="82.5" rx="7.8" ry="4.1" fill="#93C5FD" fillOpacity="0.44" />

            {/* Expressive dark eyes with dual white catchlights + natural blink */}
            <g className="ks-fox-eyes">
              <ellipse cx="73.5" cy="70.5" rx="5.6" ry="6.8" fill="#0F172A" />
              <circle cx="71.4" cy="67.8" r="2.3" fill="#FFFFFF" />
              <circle cx="75.6" cy="72.8" r="1.15" fill="#FFFFFF" fillOpacity="0.88" />

              <ellipse cx="110.5" cy="70.5" rx="5.6" ry="6.8" fill="#0F172A" />
              <circle cx="108.4" cy="67.8" r="2.3" fill="#FFFFFF" />
              <circle cx="112.6" cy="72.8" r="1.15" fill="#FFFFFF" fillOpacity="0.88" />
            </g>

            {/* Subtle friendly eyebrows */}
            <path d="M67 60.5 Q73.5 58 79 60.2" stroke="#64748B" strokeWidth="1.6" strokeLinecap="round" opacity="0.65" />
            <path d="M105 60.2 Q110.5 58 117 60.5" stroke="#64748B" strokeWidth="1.6" strokeLinecap="round" opacity="0.65" />

            {/* Cute dark-navy button nose + gentle warm smile */}
            <path
              d="M86.8 81.2 C86.8 79.2 97.2 79.2 97.2 81.2 C97.2 83.8 94.0 86.2 92.0 86.2 C90.0 86.2 86.8 83.8 86.8 81.2 Z"
              fill="#0F172A"
            />
            <ellipse cx="90.6" cy="81.0" rx="1.8" ry="0.95" fill="#FFFFFF" fillOpacity="0.68" />
            <path
              d="M83.8 89.2 Q87.9 93.4 92 89.2 Q96.1 93.4 100.2 89.2"
              stroke="#1E293B"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* Floating AI design sparkles */}
          <path
            className="ks-fox-sparkle"
            d="M154 34 L156.5 40.5 L163 43 L156.5 45.5 L154 52 L151.5 45.5 L145 43 L151.5 40.5 Z"
            fill="#0066FF"
          />
          <circle className="ks-fox-sparkle-dot" cx="30" cy="54" r="3.2" fill="#38BDF8" />
          <circle className="ks-fox-sparkle-dot" cx="163" cy="60" r="2.2" fill="#60A5FA" />
        </g>
      </svg>
    </button>
  );
}
