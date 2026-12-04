"use client";

import { useId } from "react";

export type KanshanLogoVariant = "badge" | "mark" | "mono";

// Scalable Zhihu Arctic Fox「刘看山」head silhouette (viewBox 0 0 48 48)
// Designed for razor-sharp readability at 14px/16px (pills, marquee, favicon),
// 28px/34px (navbars & Studio topbar), and 44px/48px (Login & AuthModal headers).
const FOX_HEAD_PATH =
  "M 24 15.8 C 21.4 15.8 19.6 16.3 18.2 17.2 C 16.8 12.2 14.6 8.0 12.6 7.4 C 10.8 7.8 9.4 14.6 10.2 21.6 C 8.2 24.0 7.2 26.8 8.3 29.5 C 9.5 32.4 12.2 34.8 15.8 37.0 C 18.8 38.9 21.3 39.8 24 39.8 C 26.7 39.8 29.2 38.9 32.2 37.0 C 35.8 34.8 38.5 32.4 39.7 29.5 C 40.8 26.8 39.8 24.0 37.8 21.6 C 38.6 14.6 37.2 7.8 35.4 7.4 C 33.4 8.0 31.2 12.2 29.8 17.2 C 28.4 16.3 26.6 15.8 24 15.8 Z";

const LEFT_INNER_EAR_PATH =
  "M 16.4 17.8 C 15.2 14.2 13.9 11.4 12.9 11.3 C 11.9 11.4 11.6 15.2 12.2 19.6 C 13.6 18.8 15.0 18.2 16.4 17.8 Z";

const RIGHT_INNER_EAR_PATH =
  "M 31.6 17.8 C 32.8 14.2 34.1 11.4 35.1 11.3 C 36.1 11.4 36.4 15.2 35.8 19.6 C 34.4 18.8 33.0 18.2 31.6 17.8 Z";

const NOSE_PATH =
  "M 21.6 30.8 C 21.6 29.7 26.4 29.7 26.4 30.8 C 26.4 32.1 24.9 33.3 24.0 33.3 C 23.1 33.3 21.6 32.1 21.6 30.8 Z";

const SMILE_PATH = "M 20.9 34.9 Q 22.45 36.6 24.0 34.9 Q 25.55 36.6 27.1 34.9";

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
  const earGradId = `ks-logo-ear-${uid}`;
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
            <stop offset="52%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
          <radialGradient id={sheenGradId} cx="26%" cy="16%" r="62%">
            <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.45" />
            <stop offset="65%" stopColor="#3B82F6" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={borderGradId} x1="24" y1="1" x2="24" y2="47" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.48" />
            <stop offset="45%" stopColor="#93C5FD" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id={furGradId} x1="24" y1="8" x2="24" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="76%" stopColor="#F8FBFF" />
            <stop offset="100%" stopColor="#E6F0FF" />
          </linearGradient>
          <linearGradient id={earGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#60A5FA" stopOpacity={isBadge ? "0.72" : "0.78"} />
            <stop offset="100%" stopColor="#BFDBFE" stopOpacity="0.96" />
          </linearGradient>
          <linearGradient id={markStrokeGradId} x1="10" y1="8" x2="38" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0066FF" />
            <stop offset="55%" stopColor="#1D4ED8" />
            <stop offset="100%" stopColor="#1E3A8A" />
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
          {/* Subtle grounded depth under snow-white fox silhouette on Zhihu-Blue badge */}
          {isBadge && (
            <path d={FOX_HEAD_PATH} fill="#1E3A8A" fillOpacity="0.22" transform="translate(0 1.3)" />
          )}

          {/* Crisp snow-white Arctic Fox「刘看山」head & tall pointed ears */}
          <path
            d={FOX_HEAD_PATH}
            fill={isMono ? "none" : `url(#${furGradId})`}
            stroke={isBadge ? "rgba(30, 58, 138, 0.14)" : isMark ? `url(#${markStrokeGradId})` : "currentColor"}
            strokeWidth={isBadge ? "0.9" : "2.5"}
            strokeLinejoin="round"
          />

          {/* Signature soft ice-blue inner ear triangles */}
          <path
            d={LEFT_INNER_EAR_PATH}
            fill={isMono ? "currentColor" : `url(#${earGradId})`}
            fillOpacity={isMono ? "0.2" : "1"}
          />
          <path
            d={RIGHT_INNER_EAR_PATH}
            fill={isMono ? "currentColor" : `url(#${earGradId})`}
            fillOpacity={isMono ? "0.2" : "1"}
          />

          {/* Soft Arctic sky cheek blush */}
          {!isMono && (
            <>
              <ellipse cx="14.0" cy="30.6" rx="2.3" ry="1.25" fill="#93C5FD" fillOpacity="0.46" />
              <ellipse cx="34.0" cy="30.6" rx="2.3" ry="1.25" fill="#93C5FD" fillOpacity="0.46" />
            </>
          )}

          {/* Gentle dark-navy eyes with crisp specular catchlights */}
          <ellipse cx="18.2" cy="26.4" rx="2.15" ry="2.55" fill={isMono ? "currentColor" : "#0F172A"} />
          <ellipse cx="29.8" cy="26.4" rx="2.15" ry="2.55" fill={isMono ? "currentColor" : "#0F172A"} />
          {!isMono && (
            <>
              <circle cx="17.5" cy="25.4" r="0.8" fill="#FFFFFF" />
              <circle cx="29.1" cy="25.4" r="0.8" fill="#FFFFFF" />
            </>
          )}

          {/* Cute dark-navy button nose + subtle warm smile */}
          <path d={NOSE_PATH} fill={isMono ? "currentColor" : "#0F172A"} />
          {!isMono && <ellipse cx="23.3" cy="30.6" rx="0.7" ry="0.38" fill="#FFFFFF" fillOpacity="0.62" />}
          <path
            d={SMILE_PATH}
            stroke={isMono ? "currentColor" : "#1E293B"}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
      {animated && isBadge && <span className="ks-kanshan-sheen" aria-hidden="true" />}
    </span>
  );
}
