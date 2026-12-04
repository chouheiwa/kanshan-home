"use client";

import { useId } from "react";

export type KanshanLogoVariant = "badge" | "mark" | "mono";

// Authentic official Zhihu「刘看山」Arctic Fox front-view silhouette (viewBox 0 0 48 48)
// Derived directly from the official 3D turnaround:
// - Smooth white vertical rounded capsule with two softly rounded upright fox ears
// - ONE iconic large glossy oval black nose (#111827) prominently centered on the face
// - Two small round black dot eyes (#111827) flanking the nose
// - Zero inner ear triangles, zero whiskers, zero mouth, zero scarf
const LIU_KANSHAN_BODY_PATH =
  "M 24 13.8 C 21.8 13.8 20.6 13.1 19.6 11.1 C 18.4 8.6 17.4 6.6 16.0 6.6 C 14.3 6.6 13.0 9.6 12.2 14.6 C 11.3 20.4 10.6 27.6 11.0 32.8 C 11.4 37.8 15.8 41.4 24.0 41.4 C 32.2 41.4 36.6 37.8 37.0 32.8 C 37.4 27.6 36.7 20.4 35.8 14.6 C 35.0 9.6 33.7 6.6 32.0 6.6 C 30.6 6.6 29.6 8.6 28.4 11.1 C 27.4 13.1 26.2 13.8 24 13.8 Z";

const LIU_KANSHAN_NOSE_PATH =
  "M 24 17.6 C 27.8 17.6 30.2 19.7 30.2 22.7 C 30.2 25.9 27.6 28.2 24 28.2 C 20.4 28.2 17.8 25.9 17.8 22.7 C 17.8 19.7 20.2 17.6 24 17.6 Z";

export function KanshanLogo({
  size = 34,
  variant = "badge",
  animated = false,
  className,
  label,
}: {
  size?: number;
  variant?: KanshanLogoVariant;
  animated?: boolean;
  className?: string;
  label?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const bgGradId = `ks-logo-bg-${uid}`;
  const sheenGradId = `ks-logo-sheen-${uid}`;
  const borderGradId = `ks-logo-border-${uid}`;
  const furGradId = `ks-logo-fur-${uid}`;
  const noseGradId = `ks-logo-nose-${uid}`;
  const markStrokeGradId = `ks-logo-stroke-${uid}`;

  const cls = [
    "ks-kanshan-logo",
    `ks-kanshan-logo--${variant}`,
    animated ? "is-animated" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const isBadge = variant === "badge";
  const isMark = variant === "mark";
  const isMono = variant === "mono";

  return (
    <span
      className={cls}
      style={{ width: size, height: size }}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={bgGradId} x1="4" y1="2" x2="44" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0066FF" />
            <stop offset="56%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
          <radialGradient id={sheenGradId} cx="26%" cy="16%" r="64%">
            <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.42" />
            <stop offset="65%" stopColor="#3B82F6" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={borderGradId} x1="24" y1="1" x2="24" y2="47" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.46" />
            <stop offset="45%" stopColor="#93C5FD" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id={furGradId} x1="24" y1="6.5" x2="24" y2="41.5" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="78%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#EEF4FF" />
          </linearGradient>
          <radialGradient id={noseGradId} cx="42%" cy="30%" r="68%">
            <stop offset="0%" stopColor="#374151" />
            <stop offset="48%" stopColor="#111827" />
            <stop offset="100%" stopColor="#090D16" />
          </radialGradient>
          <linearGradient id={markStrokeGradId} x1="11" y1="7" x2="37" y2="41" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0066FF" />
            <stop offset="60%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
        </defs>

        {isBadge && (
          <>
            <rect x="1" y="1" width="46" height="46" rx="12" fill={`url(#${bgGradId})`} />
            <rect x="1" y="1" width="46" height="46" rx="12" fill={`url(#${sheenGradId})`} />
            <rect x="1.5" y="1.5" width="45" height="45" rx="11.5" stroke={`url(#${borderGradId})`} strokeWidth="1" />
          </>
        )}

        <g className="ks-kanshan-fox-mark">
          {/* Subtle grounded drop depth behind white Liu Kanshan silhouette on Zhihu-Blue badge */}
          {isBadge && (
            <path d={LIU_KANSHAN_BODY_PATH} fill="#1E3A8A" fillOpacity="0.22" transform="translate(0 1.4)" />
          )}

          {/* Pure smooth white rounded capsule silhouette with two softly rounded upright fox ears */}
          <path
            d={LIU_KANSHAN_BODY_PATH}
            fill={isMono ? "none" : `url(#${furGradId})`}
            stroke={isBadge ? "rgba(30, 58, 138, 0.12)" : isMark ? `url(#${markStrokeGradId})` : "currentColor"}
            strokeWidth={isBadge ? "0.7" : "2.5"}
            strokeLinejoin="round"
          />

          {/* Two small round black dot eyes (#111827) flanking the iconic big nose */}
          <ellipse cx="14.4" cy="21.9" rx="1.35" ry="1.65" fill={isMono ? "currentColor" : "#111827"} />
          <ellipse cx="33.6" cy="21.9" rx="1.35" ry="1.65" fill={isMono ? "currentColor" : "#111827"} />

          {/* ONE iconic big glossy oval black nose (#111827) centered prominently on the face */}
          <path d={LIU_KANSHAN_NOSE_PATH} fill={isMono ? "currentColor" : `url(#${noseGradId})`} />
          {!isMono && (
            <ellipse cx="23.1" cy="20.2" rx="2.1" ry="0.95" fill="#FFFFFF" fillOpacity="0.24" />
          )}
        </g>
      </svg>
      {animated && isBadge && <span className="ks-kanshan-sheen" aria-hidden="true" />}
    </span>
  );
}
