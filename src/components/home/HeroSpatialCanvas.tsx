"use client";

// Flagship 60fps HTML5 Canvas2D Spatial Blueprint, Horizon Scan Pulse & Particle Field.
// Pure 2D GPU-composited canvas (zero extra WebGL context allocation, zero Three.js conflict).
// Automatically pauses when document is hidden or under prefers-reduced-motion: reduce.
import { useEffect, useRef } from "react";

interface Particle {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  depth: number; // 0.28..1.0 parallax factor
  radius: number;
  vx: number;
  vy: number;
  phase: number;
  hue: "cyan" | "blue" | "indigo" | "white";
}

interface BlueprintTag {
  x: number;
  y: number;
  depth: number;
  label: string;
  phase: number;
}

function createParticles(count: number): Particle[] {
  const hues: Particle["hue"][] = ["cyan", "blue", "blue", "indigo", "white"];
  const list: Particle[] = [];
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
      vx: (rand() - 0.5) * 0.0001 * depth,
      vy: -(0.000035 + rand() * 0.000095) * depth,
      phase: rand() * Math.PI * 2,
      hue: hues[i % hues.length],
    });
  }
  return list;
}

const BLUEPRINT_TAGS: readonly BlueprintTag[] = [
  { x: 0.08, y: 0.19, depth: 0.65, label: "AREA 95.0m²", phase: 0.2 },
  { x: 0.39, y: 0.14, depth: 0.52, label: "CEIL +2.80m", phase: 1.4 },
  { x: 0.92, y: 0.22, depth: 0.72, label: "5GHz -42dBm", phase: 2.6 },
  { x: 0.06, y: 0.74, depth: 0.85, label: "GRID 1220×2440", phase: 3.7 },
  { x: 0.45, y: 0.84, depth: 0.78, label: "MEP 5-REGION", phase: 4.9 },
  { x: 0.93, y: 0.78, depth: 0.82, label: "40HQ DIRECT", phase: 5.5 },
];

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

    const particles = createParticles(56);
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

      // Silky damped mouse parallax + gentle ambient breathing camera sway
      pointer.x += (pointer.tx - pointer.x) * 0.055;
      pointer.y += (pointer.ty - pointer.y) * 0.055;

      const ambientX = reducedMotion ? 0 : Math.sin(t * 0.36) * 10;
      const ambientY = reducedMotion ? 0 : Math.cos(t * 0.28) * 5;
      const pxShift = pointer.x * 28 + ambientX;
      const pyShift = pointer.y * 14 + ambientY;

      // 1. Volumetric aurora bloom + undulating horizon light ribbon
      const horizonY = height * 0.52 + pyShift * 0.35;
      const waveGrad = ctx.createRadialGradient(
        width * 0.54 + pxShift * 0.9,
        horizonY - height * 0.14,
        12,
        width * 0.54 + pxShift * 0.9,
        horizonY,
        width * 0.58,
      );
      waveGrad.addColorStop(0, "rgba(0, 102, 255, 0.24)");
      waveGrad.addColorStop(0.42, "rgba(56, 189, 248, 0.11)");
      waveGrad.addColorStop(0.75, "rgba(99, 102, 241, 0.05)");
      waveGrad.addColorStop(1, "rgba(5, 9, 20, 0)");
      ctx.fillStyle = waveGrad;
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.beginPath();
      const ribbonPoints = 20;
      for (let i = 0; i <= ribbonPoints; i++) {
        const u = i / ribbonPoints;
        const x = u * width;
        const y =
          horizonY -
          height * 0.06 +
          Math.sin(u * 4.4 + t * 0.62) * 18 +
          Math.cos(u * 2.6 - t * 0.42) * 11 +
          pyShift * 0.25;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "rgba(56, 189, 248, 0.18)";
      ctx.lineWidth = 1.6;
      ctx.shadowColor = "rgba(56, 189, 248, 0.6)";
      ctx.shadowBlur = 18;
      ctx.stroke();
      ctx.restore();

      // 2. Continuously advancing 3D-Projected Architectural Wireframe Floor Grid + Horizon Scan Pulse
      const vpX = width * 0.52 + pxShift * 0.72;
      const vpY = horizonY;
      const floorH = height - vpY;
      const zDrift = reducedMotion ? 0.35 : (t * 0.32) % 1;
      const scanPulse = reducedMotion ? 0.48 : (t * 0.24) % 1;
      const pulseDepth = Math.pow(scanPulse, 1.9);
      const pulseY = vpY + pulseDepth * floorH * 1.15;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, vpY, width, Math.max(0, floorH));
      ctx.clip();

      // Perspective horizontal depth lines
      const hRows = 15;
      for (let i = 0; i < hRows; i++) {
        const linear = (i + zDrift) / hRows;
        const depthRatio = Math.pow(linear, 2.2);
        const y = vpY + depthRatio * floorH * 1.15;
        if (y > height + 2) continue;

        // Boost luminance when the glowing horizon scan pulse sweeps across this depth row
        const pulseProx = Math.max(0, 1 - Math.abs(y - pulseY) / 48);
        const alpha = Math.min(0.48, Math.max(0.025, depthRatio * 0.36 + pulseProx * 0.24));

        const lineGrad = ctx.createLinearGradient(0, y, width, y);
        lineGrad.addColorStop(0, "rgba(0, 102, 255, 0)");
        lineGrad.addColorStop(0.2, `rgba(0, 102, 255, ${(alpha * 0.85).toFixed(3)})`);
        lineGrad.addColorStop(0.5, `rgba(56, 189, 248, ${(alpha * 1.2).toFixed(3)})`);
        lineGrad.addColorStop(0.8, `rgba(0, 102, 255, ${(alpha * 0.85).toFixed(3)})`);
        lineGrad.addColorStop(1, "rgba(0, 102, 255, 0)");

        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = 0.75 + depthRatio * 0.75 + pulseProx * 0.8;
        ctx.stroke();
      }

      // Glowing advancing Horizon Scan Pulse band sweeping forward along the 3D grid
      if (!reducedMotion && pulseY <= height + 24) {
        const pulseAlpha = Math.sin(scanPulse * Math.PI) * 0.42;
        const pulseBand = ctx.createLinearGradient(0, pulseY - 22, 0, pulseY + 18);
        pulseBand.addColorStop(0, "rgba(56, 189, 248, 0)");
        pulseBand.addColorStop(0.55, `rgba(56, 189, 248, ${pulseAlpha.toFixed(3)})`);
        pulseBand.addColorStop(1, "rgba(0, 102, 255, 0)");
        ctx.fillStyle = pulseBand;
        ctx.fillRect(0, pulseY - 22, width, 40);
      }

      // Perspective converging architectural rays from vanishing point
      const cols = 18;
      const spread = Math.max(width * 1.85, 1600);
      for (let c = -cols; c <= cols; c++) {
        const bottomX = vpX + (c / cols) * spread;
        const distFromCenter = Math.abs(c) / cols;
        const alpha = Math.max(0.03, (1 - distFromCenter * 0.88) * 0.26);
        const rayGrad = ctx.createLinearGradient(vpX, vpY, bottomX, height);
        rayGrad.addColorStop(0, "rgba(56, 189, 248, 0)");
        rayGrad.addColorStop(0.35, `rgba(0, 102, 255, ${(alpha * 0.85).toFixed(3)})`);
        rayGrad.addColorStop(1, `rgba(56, 189, 248, ${(alpha * 1.28).toFixed(3)})`);

        ctx.beginPath();
        ctx.moveTo(vpX, vpY);
        ctx.lineTo(bottomX, height + 10);
        ctx.strokeStyle = rayGrad;
        ctx.lineWidth = c % 3 === 0 ? 1.05 : 0.7;
        ctx.stroke();
      }

      // Crisp horizon blueprint glow seam with breathing highlight
      const seamPulse = reducedMotion ? 0.48 : 0.36 + 0.18 * Math.sin(t * 1.4);
      const seamGrad = ctx.createLinearGradient(0, vpY, width, vpY);
      seamGrad.addColorStop(0, "rgba(56, 189, 248, 0)");
      seamGrad.addColorStop(0.25, `rgba(0, 102, 255, ${(seamPulse * 0.72).toFixed(3)})`);
      seamGrad.addColorStop(0.52, `rgba(56, 189, 248, ${seamPulse.toFixed(3)})`);
      seamGrad.addColorStop(0.8, `rgba(0, 102, 255, ${(seamPulse * 0.72).toFixed(3)})`);
      seamGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
      ctx.beginPath();
      ctx.moveTo(0, vpY + 0.5);
      ctx.lineTo(width, vpY + 0.5);
      ctx.strokeStyle = seamGrad;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();

      // 3. Floating luminescent architectural coordinate reticles (desktop only)
      if (width >= 900) {
        ctx.save();
        ctx.font = "600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        for (const tag of BLUEPRINT_TAGS) {
          const driftY = reducedMotion ? 0 : Math.sin(t * 0.9 + tag.phase) * 5;
          const tx = tag.x * width + pxShift * tag.depth * 0.7;
          const ty = tag.y * height + pyShift * tag.depth * 0.5 + driftY;
          const fade = reducedMotion ? 0.24 : 0.16 + 0.16 * (0.5 + 0.5 * Math.sin(t * 1.1 + tag.phase));

          ctx.strokeStyle = `rgba(56, 189, 248, ${(fade * 1.3).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(tx - 4, ty);
          ctx.lineTo(tx + 4, ty);
          ctx.moveTo(tx, ty - 4);
          ctx.lineTo(tx, ty + 4);
          ctx.stroke();

          ctx.fillStyle = `rgba(125, 211, 252, ${fade.toFixed(3)})`;
          ctx.fillText(tag.label, tx + 8, ty + 3);
        }
        ctx.restore();
      }

      // 4. Softly glowing depth-parallax bokeh & blueprint coordinate particles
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
        const pulse = reducedMotion ? 0.78 : 0.52 + 0.48 * Math.sin(t * 1.45 + p.phase);
        const [r, g, b] = PARTICLE_COLORS[p.hue];
        const alpha = (0.24 + p.depth * 0.48) * pulse;

        const haloR = p.radius * 4.4;
        const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, haloR);
        halo.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.74).toFixed(3)})`);
        halo.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.24).toFixed(3)})`);
        halo.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(sx, sy, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${Math.min(0.95, alpha * 1.38).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, p.radius * 0.72, 0, Math.PI * 2);
        ctx.fill();

        if (p.depth > 0.64) {
          screenPts.push({ x: sx, y: sy, depth: p.depth });
        }
      }

      // Faint architectural constellation links between nearby foreground nodes
      const maxDist = Math.min(138, width * 0.115);
      const maxDistSq = maxDist * maxDist;
      ctx.lineWidth = 0.75;
      for (let i = 0; i < screenPts.length; i++) {
        const a = screenPts[i];
        for (let j = i + 1; j < screenPts.length; j++) {
          const b = screenPts[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxDistSq) {
            const strength = 1 - Math.sqrt(d2) / maxDist;
            ctx.strokeStyle = `rgba(56, 189, 248, ${(strength * 0.18).toFixed(3)})`;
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
