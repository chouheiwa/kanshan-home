"use client";

import { resolvePublicAssetUrl } from "@/lib/home/assetUrl";

export type KanshanLogoVariant = "badge" | "mark" | "mono";

export const KANSHAN_BRAND_ICON_128 = "/kanshan/brand-icon-128.png";
export const KANSHAN_BRAND_ICON_512 = "/kanshan/brand-icon.png";

/**
 * Official「看山家装：AI 3D全屋设计与佛山直采」brand icon
 * (3D isometric blueprint-to-showroom house + AR-goggled 3D Liu Kanshan on deep blue gradient).
 * Uses crisp 128×128 PNG for compact UI slots (14–64px, Retina sharp) and 512×512 PNG for large displays.
 */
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
  const cls = [
    "ks-kanshan-logo",
    `ks-kanshan-logo--${variant}`,
    animated ? "is-animated" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const isBadge = variant === "badge";
  const src = resolvePublicAssetUrl(size <= 64 ? KANSHAN_BRAND_ICON_128 : KANSHAN_BRAND_ICON_512);

  return (
    <span
      className={cls}
      style={{ width: size, height: size }}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        width={size}
        height={size}
        alt=""
        decoding="async"
        draggable={false}
        className="ks-kanshan-logo-img"
      />
      {animated && isBadge && <span className="ks-kanshan-sheen" aria-hidden="true" />}
    </span>
  );
}
