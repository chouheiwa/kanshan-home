"use client";

// 指北针：叠在户型图右上角。可编辑时拖动指针或用方向键对准实际的北方（5° 一档，Shift 45°）。
// north = 北方相对图的正上方顺时针的角度；没设置时按上北画成虚线，并提示用户设置。
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { northText } from "@/lib/home/north";
import type { Lang } from "@/lib/home/types";

// short：叠在户型图上的小字，要短，免得挡住房间；完整说明放在悬停提示和读屏文字里
const COPY: Record<Lang, { label: string; unset: string; short: string; hint: string; reset: string }> = {
  en: { label: "North arrow", unset: "Not set — drag the needle to point at true north", short: "Drag to set", hint: "Drag, or use the arrow keys (Shift for 45°)", reset: "Clear" },
  "zh-Hans": { label: "指北针", unset: "未设置：拖动指针对准实际的北方", short: "拖动设置朝向", hint: "拖动，或用方向键调整（按住 Shift 每次 45°）", reset: "清除" },
  "zh-Hant": { label: "指北針", unset: "未設定：拖動指針對準實際嘅北方", short: "拖動設定方向", hint: "拖動，或者用方向鍵調整（撳住 Shift 每次 45°）", reset: "清除" },
  ja: { label: "方位記号", unset: "未設定：針をドラッグして実際の北に合わせてください", short: "ドラッグで設定", hint: "ドラッグか矢印キーで調整（Shift で 45°）", reset: "解除" },
};

const snap = (d: number, step = 5) => ((Math.round(d / step) * step) % 360 + 360) % 360;

export function NorthArrow({ deg, lang, onChange, disabled }: { deg?: number; lang: Lang; onChange?: (deg: number | null) => void; disabled?: boolean }) {
  const c = COPY[lang];
  const [cur, setCur] = useState<number | undefined>(deg);
  const dragging = useRef(false); // 用 ref：按下、移动、松开可能在同一帧里连着来
  const svg = useRef<SVGSVGElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<(() => void) | null>(null);
  useEffect(() => setCur(deg), [deg]);
  // 卸载时把还没保存的调整立即保存
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    pending.current?.();
  }, []);
  const editable = !!onChange && !disabled;
  const shown = cur ?? 0;
  const letter = lang === "zh-Hans" || lang === "zh-Hant" ? "北" : "N";

  // 方向键连按时等停下来再保存，避免每按一下就写一次
  const commit = (d: number, delay = 0) => {
    if (timer.current) clearTimeout(timer.current);
    const run = () => {
      pending.current = null;
      onChange?.(d);
    };
    pending.current = run;
    timer.current = setTimeout(run, delay);
  };
  const angleAt = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return snap((Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 45 : 5;
    const delta = e.key === "ArrowRight" || e.key === "ArrowUp" ? step : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -step : 0;
    if (!delta) return;
    e.preventDefault();
    const next = snap(shown + delta, 1);
    setCur(next);
    commit(next, 500);
  };
  // 字母始终正立，放在指针尖端外侧
  const rad = (shown * Math.PI) / 180;
  const lx = Math.sin(rad) * 27;
  const ly = -Math.cos(rad) * 27;

  return (
    <div className={`north-arrow${cur === undefined ? " unset" : ""}${editable ? " editable" : ""}`}>
      <svg ref={svg} viewBox="-36 -36 72 72" width={64} height={64}
        role={editable ? "slider" : "img"} tabIndex={editable ? 0 : undefined}
        aria-label={c.label} aria-valuemin={editable ? 0 : undefined} aria-valuemax={editable ? 359 : undefined} aria-valuenow={editable ? shown : undefined}
        aria-valuetext={cur === undefined ? c.unset : northText(cur, lang)}
        onKeyDown={editable ? onKey : undefined}
        onPointerDown={editable ? (e) => {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          dragging.current = true;
          setCur(angleAt(e));
        } : undefined}
        onPointerMove={editable ? (e) => dragging.current && setCur(angleAt(e)) : undefined}
        onPointerUp={editable ? (e) => {
          if (!dragging.current) return;
          dragging.current = false;
          const d = angleAt(e);
          setCur(d);
          commit(d);
        } : undefined}
        onPointerCancel={() => (dragging.current = false)}>
        <title>{`${cur === undefined ? c.unset : northText(cur, lang)}${editable ? `\n${c.hint}` : ""}`}</title>
        <circle r={20} className="north-ring" />
        {[0, 90, 180, 270].map((t) => (
          <line key={t} x1={0} y1={-20} x2={0} y2={-16} transform={`rotate(${t + shown})`} className="north-tick" />
        ))}
        <g transform={`rotate(${shown})`}>
          <polygon points="0,-17 5.5,0 0,-3 -5.5,0" className="north-needle" />
          <polygon points="0,17 5.5,0 0,3 -5.5,0" className="north-tail" />
        </g>
        <circle r={1.8} className="north-pin" />
        <text x={lx} y={ly} textAnchor="middle" dominantBaseline="central" className="north-letter">{letter}</text>
      </svg>
      {editable && (
        <small className="north-caption">
          {cur === undefined ? c.short : <>{cur}° · <button type="button" onClick={() => { setCur(undefined); onChange?.(null); }}>{c.reset}</button></>}
        </small>
      )}
    </div>
  );
}
