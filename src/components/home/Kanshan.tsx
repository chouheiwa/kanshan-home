// 刘看山（知乎官方 IP，赛事开放素材）：看山师傅的形象。
// 待机 / 忙碌 / 挥手三种状态；动图用 WebP（scripts/kanshan-assets.ts 从官方 GIF 生成），
// 系统开启「减少动态效果」时只显示静态首帧。不含交互，服务端和客户端组件都能用。
export type KanshanMood = "idle" | "working" | "wave";

const FILE: Record<KanshanMood, string> = { idle: "idle", working: "sway", wave: "wave" };

export function Kanshan({ mood = "idle", size = 40, className, alt = "" }: { mood?: KanshanMood; size?: number; className?: string; alt?: string }) {
  const px = size > 80 ? 240 : 160;
  const base = `/kanshan/${FILE[mood]}-${px}`;
  return (
    <picture className="kanshan">
      <source srcSet={`${base}.webp`} type="image/webp" media="(prefers-reduced-motion: no-preference)" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={className} src={`${base}.png`} width={size} height={size} alt={alt} decoding="async" draggable={false} />
    </picture>
  );
}
