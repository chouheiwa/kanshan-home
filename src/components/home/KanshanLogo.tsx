"use client";

import { useId } from "react";

export type KanshanLogoVariant = "badge" | "mark" | "mono";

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
  const markGradId = `ks-logo-mark-${uid}`;
  const ridgeGradId = `ks-logo-ridge-${uid}`;
  const borderGradId = `ks-logo-border-${uid}`;

  const cls = [
    "ks-shan-logo",
    `ks-shan-logo--${variant}`,
    animated ? "is-animated" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  // Iconic architectural geometric 「山」字 mark (crisp at 16px, 24px, 32px, 44px, 64px)
  // Three balanced beveled peaks standing on a grounded horizontal base beam.
  const shanPaths = (
    <g className="ks-shan-peaks">
      {/* Grounded architectural base beam + symmetrical left/right vertical peaks + tall center peak */}
      <path
        d="
          M 10.5 22.8
          L 13.6 19.6
          L 16.4 22.4
          L 16.4 31.6
          L 21.1 31.6
          L 21.1 13.4
          L 24.0 10.2
          L 26.9 13.4
          L 26.9 31.6
          L 31.6 31.6
          L 31.6 22.4
          L 34.4 19.6
          L 37.5 22.8
          L 37.5 34.4
          C 37.5 36.0 36.2 37.2 34.6 37.2
          L 13.4 37.2
          C 11.8 37.2 10.5 36.0 10.5 34.4
          Z
        "
        fill={variant === "badge" ? "#FFFFFF" : variant === "mark" ? `url(#${markGradId})` : "currentColor"}
      />
      {/* Crisp architectural bevel ridge facet on central peak */}
      {variant !== "mono" && (
        <path
          d="M 24.0 10.2 L 26.9 13.4 L 26.9 31.6 L 24.0 31.6 Z"
          fill={variant === "badge" ? `url(#${ridgeGradId})` : "rgba(255, 255, 255, 0.24)"}
        />
      )}
      {/* Subtle precision roofline accent notch on left & right shoulders */}
      {variant === "badge" && (
        <>
          <path d="M 13.6 19.6 L 16.4 22.4 L 16.4 31.6 L 14.3 31.6 L 14.3 21.6 Z" fill="rgba(191, 219, 254, 0.34)" />
          <path d="M 34.4 19.6 L 37.5 22.8 L 37.5 34.4 L 35.1 34.4 L 35.1 22.1 Z" fill="rgba(191, 219, 254, 0.28)" />
        </>
      )}
    </g>
  );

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
            <stop offset="45%" stopColor="#93C5FD" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id={markGradId} x1="10" y1="10" x2="38" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0066FF" />
            <stop offset="55%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
          <linearGradient id={ridgeGradId} x1="24" y1="10" x2="27" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#DBEAFE" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#BFDBFE" stopOpacity="0.2" />
          </linearGradient>
        </defs>

        {variant === "badge" && (
          <>
            <rect x="1" y="1" width="46" height="46" rx="12" fill={`url(#${bgGradId})`} />
            <rect x="1" y="1" width="46" height="46" rx="12" fill={`url(#${sheenGradId})`} />
            <rect x="1.5" y="1.5" width="45" height="45" rx="11.5" stroke={`url(#${borderGradId})`} strokeWidth="1" />
          </>
        )}

        {shanPaths}
      </svg>
      {animated && variant === "badge" && <span className="ks-shan-sheen" aria-hidden="true" />}
    </span>
  );
}
