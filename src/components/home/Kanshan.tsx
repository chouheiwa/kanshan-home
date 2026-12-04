// Animated Zhihu Arctic Fox Mascot wrapper for 看山家装 AI 顾问 & 看山师傅.
// Preserves the KanshanMood prop interface for seamless compatibility across server & client components.
import { KanshanMascot } from "./KanshanMascot";

export type KanshanMood = "idle" | "working" | "wave";

export const KANSHAN_BRAND_ALT = "看山家装 · 刘看山北极狐";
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
  const variant = size >= 76 ? "guide" : "avatar";
  return (
    <KanshanMascot
      variant={variant}
      mood={mood}
      size={size}
      className={className}
      alt={alt}
    />
  );
}
