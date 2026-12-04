"use client";

// Lightweight 60fps HTML5 Canvas2D Spatial Blueprint & Particle Field for the Midnight Cinema Hero.
// Zero WebGL context allocation (avoids competing with Three.js Studio canvases).
// Automatically pauses when the document tab is hidden or under prefers-reduced-motion: reduce.
import { useEffect, useRef } from "react";

interface Particle {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  depth: number; // 0.25..1.0 parallax factor
  radius: number;
  vx: number;
  vy: number;
  phase: number;
  hue: "cyan" | "blue" | "indigo" | "white";
}

function createParticles(count: number): Particle[] {
  const hues: Particle["hue"][] = ["cyan", "blue", "blue", "indigo", "white"];
  const list: Particle[] = [];
  // Deterministic LCG so SSR/hydration & repeat renders produce crisp balanced placement
  let seed = 20260403;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < count; i++) {
    const depth = 0.28 + rand() * 0.72;
    list.push({
      x: rand(),
      y: rand() * 0.92,
      depth,
      radius: 1.0 + depth * 2.2,
      vx: (rand() - 0.5) * 0.00009 * depth,
      vy: -(0.00003 + rand() * 0.00009) * depth,
      phase: rand() * Math.PI * 2,
      hue: hues[i % hues.length],
    });
  }
  return list;
}

const PARTICLE_COLORS: Record<Particle["hue"], [number, number, number]> = {
  cyan: [56, 189, 248],
  blue: [0, 102, 255],
  indigo: [129, 140, 248],
  white: [226, 242, 255],
};

export function HeroSpatialCanvas({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const particles = createParticles(54);
    let width = 0;
    let height = 0;
    let dpr = 1;
    let raf = 0;
    let hidden = typeof document !== "undefined" ? document.hidden : false;

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      pointer.tx = Math.max(-1, Math.min(1, nx));
      pointer.ty = Math.max(-1, Math.min(1, ny));
    };

    const onPointerLeave = () => {
      pointer.tx = 0;
      pointer.ty = 0;
    };

    const drawFrame = (timeMs: number) => {
      ctx.clearRect(0, 0, width, height);
      const t = timeMs * 0.001;

      // Smooth pointer parallax easing
      pointer.x += (pointer.tx - pointer.x) * 0.055;
      pointer.y += (pointer.ty - pointer.y) * 0.055;

      const pxShift = pointer.x * 26;
      const pyShift = pointer.y * 14;

      // 1. Slow volumetric aurora wave bands behind horizon
      const horizonY = height * 0.52 + pyShift * 0.35;
      const waveGrad = ctx.createRadialGradient(
        width * 0.54 + pxShift * 0.9,
        horizonY - height * 0.14,
        12,
        width * 0.54 + pxShift * 0.9,
        horizonY,
        width * 0.56,
      );
      waveGrad.addColorStop(0, "rgba(0, 102, 255, 0.22)");
      waveGrad.addColorStop(0.42, "rgba(56, 189, 248, 0.10)");
      waveGrad.addColorStop(0.75, "rgba(99, 102, 241, 0.05)");
      waveGrad.addColorStop(1, "rgba(5, 9, 20, 0)");
      ctx.fillStyle = waveGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle glowing volumetric aurora ribbon curving across horizon
      ctx.save();
      ctx.beginPath();
      const ribbonPoints = 18;
      for (let i = 0; i <= ribbonPoints; i++) {
        const u = i / ribbonPoints;
        const x = u * width;
        const y =
          horizonY -
          height * 0.06 +
          Math.sin(u * 4.2 + t * 0.55) * 18 +
          Math.cos(u * 2.5 - t * 0.38) * 11 +
          pyShift * 0.25;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "rgba(56, 189, 248, 0.16)";
      ctx.lineWidth = 1.6;
      ctx.shadowColor = "rgba(56, 189, 248, 0.55)";
      ctx.shadowBlur = 18;
      ctx.stroke();
      ctx.restore();

      // 2. 3D-Projected Architectural Perspective Grid Floor drifting forward into horizon
      const vpX = width * 0.52 + pxShift * 0.7;
      const vpY = horizonY;
      const floorH = height - vpY;
      const zDrift = reducedMotion ? 0.35 : (t * 0.24) % 1;

      ctx.save();
      // Clip to floor region below horizon
      ctx.beginPath();
      ctx.rect(0, vpY, width, Math.max(0, floorH));
      ctx.clip();

      // Perspective horizontal depth lines (non-linear 1/z spacing for true 3D projection)
      const hRows = 14;
      for (let i = 0; i < hRows; i++) {
        const linear = (i + zDrift) / hRows;
        // Exponential perspective foreshortening: dense near horizon, wide in foreground
        const depthRatio = Math.pow(linear, 2.25);
        const y = vpY + depthRatio * floorH * 1.15;
        if (y > height + 2) continue;
        const alpha = Math.min(0.32, Math.max(0.02, depthRatio * 0.38));

        const lineGrad = ctx.createLinearGradient(0, y, width, y);
        lineGrad.addColorStop(0, "rgba(0, 102, 255, 0)");
        lineGrad.addColorStop(0.22, `rgba(0, 102, 255, ${(alpha * 0.85).toFixed(3)})`);
        lineGrad.addColorStop(0.5, `rgba(56, 189, 248, ${(alpha * 1.15).toFixed(3)})`);
        lineGrad.addColorStop(0.78, `rgba(0, 102, 255, ${(alpha * 0.85).toFixed(3)})`);
        lineGrad.addColorStop(1, "rgba(0, 102, 255, 0)");

        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = 0.75 + depthRatio * 0.75;
        ctx.stroke();
      }

      // Perspective converging architectural rays from vanishing point
      const cols = 18;
      const spread = Math.max(width * 1.85, 1600);
      for (let c = -cols; c <= cols; c++) {
        const bottomX = vpX + (c / cols) * spread;
        const distFromCenter = Math.abs(c) / cols;
        const alpha = Math.max(0.03, (1 - distFromCenter * 0.88) * 0.24);
        const rayGrad = ctx.createLinearGradient(vpX, vpY, bottomX, height);
        rayGrad.addColorStop(0, "rgba(56, 189, 248, 0)");
        rayGrad.addColorStop(0.35, `rgba(0, 102, 255, ${(alpha * 0.85).toFixed(3)})`);
        rayGrad.addColorStop(1, `rgba(56, 189, 248, ${(alpha * 1.25).toFixed(3)})`);

        ctx.beginPath();
        ctx.moveTo(vpX, vpY);
        ctx.lineTo(bottomX, height + 10);
        ctx.strokeStyle = rayGrad;
        ctx.lineWidth = c % 3 === 0 ? 1.05 : 0.7;
        ctx.stroke();
      }

      // Crisp horizon blueprint glow seam
      const seamGrad = ctx.createLinearGradient(0, vpY, width, vpY);
      seamGrad.addColorStop(0, "rgba(56, 189, 248, 0)");
      seamGrad.addColorStop(0.25, "rgba(0, 102, 255, 0.28)");
      seamGrad.addColorStop(0.52, "rgba(56, 189, 248, 0.45)");
      seamGrad.addColorStop(0.8, "rgba(0, 102, 255, 0.26)");
      seamGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
      ctx.beginPath();
      ctx.moveTo(0, vpY + 0.5);
      ctx.lineTo(width, vpY + 0.5);
      ctx.strokeStyle = seamGrad;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();

      // 3. Softly glowing depth-parallax bokeh & blueprint coordinate particles
      const screenPts: Array<{ x: number; y: number; depth: number }> = [];
      for (const p of particles) {
        if (!reducedMotion) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.x < -0.04) p.x = 1.04;
          if (p.x > 1.04) p.x = -0.04;
          if (p.y < -0.05) p.y = 0.98;
          if (p.y > 1.02) p.y = 0.02;
        }

        const sx = p.x * width + pxShift * p.depth * 1.1;
        const sy = p.y * height + pyShift * p.depth * 0.85;
        const pulse = reducedMotion ? 0.78 : 0.55 + 0.45 * Math.sin(t * 1.35 + p.phase);
        const [r, g, b] = PARTICLE_COLORS[p.hue];
        const alpha = (0.22 + p.depth * 0.48) * pulse;

        // Soft outer bokeh halo
        const haloR = p.radius * 4.2;
        const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, haloR);
        halo.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.72).toFixed(3)})`);
        halo.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.22).toFixed(3)})`);
        halo.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(sx, sy, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp glowing core dot
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${Math.min(0.95, alpha * 1.35).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, p.radius * 0.72, 0, Math.PI * 2);
        ctx.fill();

        if (p.depth > 0.65) {
          screenPts.push({ x: sx, y: sy, depth: p.depth });
        }
      }

      // Faint architectural constellation links between nearby foreground blueprint nodes
      const maxDist = Math.min(132, width * 0.11);
      const maxDistSq = maxDist * maxDist;
      ctx.lineWidth = 0.7;
      for (let i = 0; i < screenPts.length; i++) {
        const a = screenPts[i];
        for (let j = i + 1; j < screenPts.length; j++) {
          const b = screenPts[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxDistSq) {
            const strength = 1 - Math.sqrt(d2) / maxDist;
            ctx.strokeStyle = `rgba(56, 189, 248, ${(strength * 0.16).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
    };

    if (reducedMotion) {
      drawFrame(1800);
      return () => {
        ro?.disconnect();
      };
    }

    const onVisibility = () => {
      hidden = document.hidden;
      if (!hidden && !raf) {
        raf = requestAnimationFrame(loop);
      }
    };

    const loop = (now: number) => {
      if (hidden) {
        raf = 0;
        return;
      }
      drawFrame(now);
      raf = requestAnimationFrame(loop);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    raf = requestAnimationFrame(loop);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      className="kh-spatial-canvas"
      data-testid="hero-spatial-canvas"
      aria-hidden="true"
    />
  );
}
