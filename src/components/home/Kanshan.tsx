// Modern geometric AI Sparkle / Architectural Studio emblem for 看山家装 AI 顾问.
// Preserves the KanshanMood prop interface for seamless compatibility across server & client components.
export type KanshanMood = "idle" | "working" | "wave";

export const KANSHAN_BRAND_ALT = "看山家装";
export const KANSHAN_ADVISOR_LABEL = "看山家装 AI 顾问";

export function Kanshan({
  mood = "idle",
  size = 40,
  className,
  alt = "",
}: {
  mood?: KanshanMood;
  size?: number;
  className?: string;
  alt?: string;
}) {
  const cls = ["ks-ai-emblem", `mood-${mood}`, className].filter(Boolean).join(" ");
  const strokeW = size <= 32 ? 1.8 : 1.6;
  return (
    <span
      className={cls}
      style={{ width: size, height: size }}
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
    >
      <svg
        width={Math.round(size * 0.62)}
        height={Math.round(size * 0.62)}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        {/* Architectural AI 4-point sparkle + precision grid accent */}
        <path
          d="M12 2.5L14.3 9.7L21.5 12L14.3 14.3L12 21.5L9.7 14.3L2.5 12L9.7 9.7L12 2.5Z"
          fill="currentColor"
          fillOpacity="0.16"
          stroke="currentColor"
          strokeWidth={strokeW}
          strokeLinejoin="round"
        />
        <circle cx="18.8" cy="5.2" r="1.4" fill="currentColor" />
        <circle cx="5.2" cy="18.8" r="1" fill="currentColor" fillOpacity="0.6" />
      </svg>
    </span>
  );
}
