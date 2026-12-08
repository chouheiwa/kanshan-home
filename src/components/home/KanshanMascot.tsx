"use client";

// Official Zhihu Arctic Fox Mascot「刘看山」— Animated 3D Transparent WebP
// Renders the real official 320×320 20fps transparent animated 3D Liu Kanshan
// across 6 semantic actions, with automatic native <picture> fallback to
// /kanshan/static.png under prefers-reduced-motion: reduce.
import { useState } from "react";
import { resolvePublicAssetUrl } from "@/lib/home/assetUrl";

export type MascotVariant = "hero" | "avatar" | "guide";
export type MascotMood = "idle" | "working" | "wave" | "excited";
export type KanshanAction = "greet" | "laptop" | "idle" | "sway" | "ball" | "sleep";

export const KANSHAN_ASSET_MAP: Record<KanshanAction, string> = {
  greet: "/kanshan/greet.webp",
  laptop: "/kanshan/laptop.webp",
  idle: "/kanshan/idle.webp",
  sway: "/kanshan/sway.webp",
  ball: "/kanshan/ball.webp",
  sleep: "/kanshan/sleep.webp",
};

export const KANSHAN_STATIC_SRC = "/kanshan/static.png";

export function moodToKanshanAction(mood: MascotMood): KanshanAction {
  switch (mood) {
    case "working":
      return "laptop";
    case "wave":
      return "greet";
    case "excited":
      return "ball";
    case "idle":
    default:
      return "idle";
  }
}

export function KanshanMascot({
  variant = "hero",
  mood = "idle",
  action,
  hoverAction,
  size,
  interactive = false,
  className,
  alt,
  onInteract,
}: {
  variant?: MascotVariant;
  mood?: MascotMood;
  action?: KanshanAction;
  hoverAction?: KanshanAction;
  size?: number;
  interactive?: boolean;
  className?: string;
  alt?: string;
  onInteract?: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [bursting, setBursting] = useState(false);

  const resolvedSize = size ?? (variant === "hero" ? 96 : variant === "guide" ? 84 : 40);
  const baseAction: KanshanAction = action ?? moodToKanshanAction(mood);
  const activeAction: KanshanAction =
    interactive && hovered ? (hoverAction ?? (baseAction === "sway" ? "ball" : "sway")) : baseAction;
  const assetSrc = resolvePublicAssetUrl(KANSHAN_ASSET_MAP[activeAction]);
  const staticSrc = resolvePublicAssetUrl(KANSHAN_STATIC_SRC);

  const triggerCheer = () => {
    if (!interactive) return;
    setBursting(true);
    onInteract?.();
    window.setTimeout(() => setBursting(false), 620);
  };

  const cls = [
    "ks-fox-mascot",
    `ks-fox--${variant}`,
    `ks-fox-action-${activeAction}`,
    interactive ? "is-interactive" : "",
    bursting ? "is-bursting" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const isButton = variant === "hero" || interactive;

  const media = (
    <picture className="ks-fox-picture">
      <source srcSet={staticSrc} media="(prefers-reduced-motion: reduce)" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={assetSrc}
        alt={isButton ? "" : (alt || "")}
        width={resolvedSize}
        height={resolvedSize}
        decoding="async"
        draggable={false}
        className="ks-fox-img"
      />
    </picture>
  );

  if (isButton) {
    return (
      <button
        type="button"
        className={cls}
        style={{ width: resolvedSize, height: resolvedSize }}
        aria-label={alt || "知乎刘看山吉祥物 · 点击互动"}
        data-kanshan-action={activeAction}
        onMouseEnter={interactive ? () => setHovered(true) : undefined}
        onMouseLeave={interactive ? () => setHovered(false) : undefined}
        onClick={interactive ? triggerCheer : undefined}
      >
        {media}
      </button>
    );
  }

  return (
    <span
      className={cls}
      style={{ width: resolvedSize, height: resolvedSize }}
      data-kanshan-action={activeAction}
      aria-hidden={alt ? undefined : true}
    >
      {media}
    </span>
  );
}
