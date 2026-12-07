"use client";
// 程序化纹理（Canvas 生成，不依赖外部图片）：木地板、瓷砖、木纹、羊毛地毯、按房间规格生成的铺贴纹理。
// Stage 9: 升级为物理 PBR 联动三贴图集（albedo + bumpMap + roughnessMap），含橡木/胡桃/人字拼、洞石/微水泥凹槽美缝、微纹理艺术漆、木格栅与羊羔绒布艺。
// UV 单位为米：ShapeGeometry 的 UV 直接取形状坐标，所以 1 个纹理周期 = 1 米 × repeat 的倒数。
import * as THREE from "three";
import { PBR_MATERIAL_PRESETS } from "@/lib/home/pbrAssets";
import type { SurfaceMaterialSpec } from "@/lib/home/surfaceBrush";
import type { RoomFloorTiling } from "@/lib/home/tiling/types";

export type PbrTextureSet = {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  bumpScale: number;
  roughness: number;
  metalness: number;
  envMapIntensity: number;
};

const rendererCaches = new WeakMap<THREE.WebGLRenderer, Map<string, THREE.Texture>>();
const fallbackCache = new Map<string, THREE.Texture>();
const pbrRendererCaches = new WeakMap<THREE.WebGLRenderer, Map<string, PbrTextureSet>>();
const pbrFallbackCache = new Map<string, PbrTextureSet>();

function storeFor(gl?: THREE.WebGLRenderer): Map<string, THREE.Texture> {
  if (!gl) return fallbackCache;
  let m = rendererCaches.get(gl);
  if (!m) {
    m = new Map();
    rendererCaches.set(gl, m);
  }
  return m;
}

function pbrStoreFor(gl?: THREE.WebGLRenderer): Map<string, PbrTextureSet> {
  if (!gl) return pbrFallbackCache;
  let m = pbrRendererCaches.get(gl);
  if (!m) {
    m = new Map();
    pbrRendererCaches.set(gl, m);
  }
  return m;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function shadeHex(hex: string, k: number) {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, k);
  return `#${c.getHexString()}`;
}

/** Convert a CSS hex color to same-hue rgba() in sRGB space (never fall back to transparent black). */
export function hexToRgba(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const cleaned = hex.trim().replace(/^#/, "");
  let r = 246;
  let g = 243;
  let b = 238;
  if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    r = parseInt(cleaned.slice(0, 2), 16);
    g = parseInt(cleaned.slice(2, 4), 16);
    b = parseInt(cleaned.slice(4, 6), 16);
  } else if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    r = parseInt(cleaned[0] + cleaned[0], 16);
    g = parseInt(cleaned[1] + cleaned[1], 16);
    b = parseInt(cleaned[2] + cleaned[2], 16);
  } else {
    const c = new THREE.Color(hex);
    const out = { r: 0, g: 0, b: 0 };
    c.getRGB(out, THREE.SRGBColorSpace);
    r = Math.round(out.r * 255);
    g = Math.round(out.g * 255);
    b = Math.round(out.b * 255);
  }
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function gray(v: number): string {
  const n = Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${n},${n},${n})`;
}

function makeCanvas(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function wrapTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  srgb: boolean,
  offset?: [number, number],
  rotation = 0,
): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  if (offset) t.offset.set(offset[0], offset[1]);
  if (Math.abs(rotation) > 1e-4) t.rotation = rotation;
  t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

function finish(canvas: HTMLCanvasElement, key: string, repeat: number, srgb = true, gl?: THREE.WebGLRenderer) {
  const t = wrapTexture(canvas, repeat, repeat, srgb);
  storeFor(gl).set(key, t);
  return t;
}

// ---------------- Legacy single-map exports (kept for backward compatibility) ----------------

/** 橡木地板：一个纹理周期 1.2m，宽 15cm 的板条错缝排列 */
export function woodFloor(base = "#c9a27a", gl?: THREE.WebGLRenderer): THREE.Texture {
  return pbrWoodFloor("oak", base, gl).map;
}

/** 瓷砖：60cm 方砖，浅色勾缝 */
export function tiles(base = "#e9e6e0", size = 0.6, gl?: THREE.WebGLRenderer): THREE.Texture {
  return pbrTileFloor(base, size, "travertine", gl).map;
}

/** 家具用木纹（贴在 0~1 UV 的盒子面上） */
export function woodGrain(base: string, gl?: THREE.WebGLRenderer): THREE.Texture {
  return pbrWoodGrainSet(base, gl).map;
}

/** 羊毛 / 织物：细噪点，让布面不那么塑料 */
export function fabric(base: string, coarse = false, gl?: THREE.WebGLRenderer): THREE.Texture {
  return pbrFabricSet(base, coarse, gl).map;
}

export function stripePaper(base: string, repeat: number, gl?: THREE.WebGLRenderer): THREE.Texture {
  const cache = storeFor(gl);
  const key = `wall-stripe-${base}-${repeat}`;
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = shadeHex(base, -0.055);
  ctx.fillRect(7, 0, 21, 64);
  ctx.fillStyle = shadeHex(base, 0.028);
  ctx.fillRect(30, 0, 3, 64);
  return finish(canvas, key, repeat, true, gl);
}

// ---------------- Stage 9: Matched Procedural PBR Texture Sets (Albedo + Bump + Roughness) ----------------

/**
 * Procedural PBR wood flooring (Natural Oak, American Walnut, or Herringbone Parquet)
 * generating synchronized Albedo + Bump (bevel & wood pores) + Roughness (matte grooves vs satin wood grain).
 */
export function pbrWoodFloor(
  variant: "oak" | "walnut" | "herringbone" = "oak",
  baseOverride?: string,
  gl?: THREE.WebGLRenderer,
): PbrTextureSet {
  const preset =
    variant === "walnut"
      ? PBR_MATERIAL_PRESETS.walnut_plank
      : variant === "herringbone"
      ? PBR_MATERIAL_PRESETS.herringbone_wood
      : PBR_MATERIAL_PRESETS.oak_plank;
  const base = baseOverride ?? preset.baseHex;
  const cache = pbrStoreFor(gl);
  const key = `pbr-wood-${variant}-${base}`;
  if (cache.has(key)) return cache.get(key)!;

  const S = 1024;
  const [cAlb, gAlb] = makeCanvas(S);
  const [cBmp, gBmp] = makeCanvas(S);
  const [cRgh, gRgh] = makeCanvas(S);
  const r = rng(variant === "walnut" ? 23 : variant === "herringbone" ? 41 : 7);

  // Neutral high ground for bump (200) and mid roughness (~155)
  gBmp.fillStyle = gray(205);
  gBmp.fillRect(0, 0, S, S);
  const baseRoughByte = Math.round(((preset.roughnessRange[0] + preset.roughnessRange[1]) * 0.5) * 255);
  gRgh.fillStyle = gray(baseRoughByte);
  gRgh.fillRect(0, 0, S, S);

  if (variant === "herringbone") {
    // Seamless herringbone chevron blocks
    const cols = 8;
    const rows = 8;
    const cw = S / cols;
    const ch = S / rows;
    gAlb.fillStyle = shadeHex(base, -0.2);
    gAlb.fillRect(0, 0, S, S);
    for (let row = -1; row <= rows + 1; row++) {
      for (let col = -1; col <= cols + 1; col++) {
        const even = (row + col) % 2 === 0;
        const x0 = col * cw;
        const y0 = row * ch;
        const shade = (r() - 0.5) * 0.095;
        const rghByte = Math.round((preset.roughnessRange[0] + r() * (preset.roughnessRange[1] - preset.roughnessRange[0]) * 0.65) * 255);
        gAlb.save();
        gBmp.save();
        gRgh.save();
        gAlb.translate(x0 + cw / 2, y0 + ch / 2);
        gBmp.translate(x0 + cw / 2, y0 + ch / 2);
        gRgh.translate(x0 + cw / 2, y0 + ch / 2);
        const ang = even ? Math.PI / 4 : -Math.PI / 4;
        gAlb.rotate(ang);
        gBmp.rotate(ang);
        gRgh.rotate(ang);
        const pw = cw * 1.42;
        const ph = ch * 0.68;
        gAlb.fillStyle = shadeHex(base, shade);
        gAlb.fillRect(-pw / 2 + 1.5, -ph / 2 + 1.5, pw - 3, ph - 3);
        gBmp.fillStyle = gray(212 + (r() - 0.5) * 16);
        gBmp.fillRect(-pw / 2 + 2, -ph / 2 + 2, pw - 4, ph - 4);
        gRgh.fillStyle = gray(rghByte);
        gRgh.fillRect(-pw / 2 + 2, -ph / 2 + 2, pw - 4, ph - 4);
        // Fine grain lines along plank
        for (let k = 0; k < 8; k++) {
          const gy = -ph / 2 + 4 + r() * (ph - 8);
          gAlb.globalAlpha = 0.14;
          gAlb.strokeStyle = shadeHex(base, -0.16 - r() * 0.08);
          gAlb.lineWidth = 1 + r() * 1.2;
          gAlb.beginPath();
          gAlb.moveTo(-pw / 2 + 2, gy);
          gAlb.lineTo(pw / 2 - 2, gy + (r() - 0.5) * 4);
          gAlb.stroke();
          gBmp.strokeStyle = gray(175);
          gBmp.lineWidth = 1;
          gBmp.beginPath();
          gBmp.moveTo(-pw / 2 + 2, gy);
          gBmp.lineTo(pw / 2 - 2, gy + (r() - 0.5) * 4);
          gBmp.stroke();
        }
        // Dark beveled seam
        gAlb.globalAlpha = 1;
        gAlb.strokeStyle = shadeHex(base, -0.24);
        gAlb.lineWidth = 2;
        gAlb.strokeRect(-pw / 2 + 1, -ph / 2 + 1, pw - 2, ph - 2);
        gBmp.strokeStyle = gray(52);
        gBmp.lineWidth = 2.5;
        gBmp.strokeRect(-pw / 2 + 1, -ph / 2 + 1, pw - 2, ph - 2);
        gRgh.strokeStyle = gray(242);
        gRgh.lineWidth = 2.5;
        gRgh.strokeRect(-pw / 2 + 1, -ph / 2 + 1, pw - 2, ph - 2);
        gAlb.restore();
        gBmp.restore();
        gRgh.restore();
      }
    }
  } else {
    // Staggered architectural planks (8 rows per 1.2m -> 15cm wide planks)
    const rows = 8;
    const h = S / rows;
    for (let i = 0; i < rows; i++) {
      let x = -r() * S * 0.55;
      while (x < S) {
        const len = S * (0.42 + r() * 0.52);
        const tone = (r() - 0.5) * 0.09;
        const plankRough = Math.round((preset.roughnessRange[0] + r() * (preset.roughnessRange[1] - preset.roughnessRange[0]) * 0.55) * 255);
        gAlb.fillStyle = shadeHex(base, tone);
        gAlb.fillRect(x, i * h, len, h);
        gBmp.fillStyle = gray(212 + (r() - 0.5) * 14);
        gBmp.fillRect(x + 2, i * h + 2, len - 3, h - 3);
        gRgh.fillStyle = gray(plankRough);
        gRgh.fillRect(x + 2, i * h + 2, len - 3, h - 3);

        // Cathedral wood grain curves + subtle micro-pores in bump/roughness
        for (let k = 0; k < 18; k++) {
          const y = i * h + 4 + r() * (h - 8);
          const cy1 = y + (r() - 0.5) * 12;
          const cy2 = y + (r() - 0.5) * 12;
          const ey = y + (r() - 0.5) * 7;
          const lw = 0.8 + r() * 1.8;

          gAlb.globalAlpha = 0.11 + r() * 0.08;
          gAlb.strokeStyle = shadeHex(base, -0.14 - r() * 0.1);
          gAlb.lineWidth = lw;
          gAlb.beginPath();
          gAlb.moveTo(x, y);
          gAlb.bezierCurveTo(x + len * 0.32, cy1, x + len * 0.66, cy2, x + len, ey);
          gAlb.stroke();

          gBmp.globalAlpha = 0.35;
          gBmp.strokeStyle = gray(158);
          gBmp.lineWidth = lw * 0.85;
          gBmp.beginPath();
          gBmp.moveTo(x, y);
          gBmp.bezierCurveTo(x + len * 0.32, cy1, x + len * 0.66, cy2, x + len, ey);
          gBmp.stroke();

          gRgh.globalAlpha = 0.28;
          gRgh.strokeStyle = gray(Math.min(250, plankRough + 36));
          gRgh.lineWidth = lw;
          gRgh.beginPath();
          gRgh.moveTo(x, y);
          gRgh.bezierCurveTo(x + len * 0.32, cy1, x + len * 0.66, cy2, x + len, ey);
          gRgh.stroke();
        }
        gAlb.globalAlpha = 1;
        gBmp.globalAlpha = 1;
        gRgh.globalAlpha = 1;

        // End-joint bevel groove (recessed height, matte roughness)
        gAlb.fillStyle = shadeHex(base, -0.24);
        gAlb.fillRect(x, i * h, 2.5, h);
        gBmp.fillStyle = gray(48);
        gBmp.fillRect(x, i * h, 3, h);
        gRgh.fillStyle = gray(245);
        gRgh.fillRect(x, i * h, 3, h);

        x += len;
      }
      // Long plank seam bevel
      gAlb.fillStyle = shadeHex(base, -0.22);
      gAlb.fillRect(0, i * h, S, 2.5);
      gBmp.fillStyle = gray(44);
      gBmp.fillRect(0, i * h, S, 3);
      gRgh.fillStyle = gray(245);
      gRgh.fillRect(0, i * h, S, 3);
    }
  }

  const rep = 1 / preset.tilePeriodM;
  const set: PbrTextureSet = {
    map: wrapTexture(cAlb, rep, rep, true),
    bumpMap: wrapTexture(cBmp, rep, rep, false),
    roughnessMap: wrapTexture(cRgh, rep, rep, false),
    bumpScale: preset.bumpScale,
    roughness: preset.roughnessScalar,
    metalness: preset.metalness,
    envMapIntensity: preset.envMapIntensity,
  };
  cache.set(key, set);
  return set;
}

/**
 * Procedural PBR stone/porcelain tile flooring with warm travertine micro-veining & recessed matte grout.
 */
export function pbrTileFloor(
  baseOverride?: string,
  sizeM = 0.6,
  variant: "travertine" | "porcelain" = "travertine",
  gl?: THREE.WebGLRenderer,
): PbrTextureSet {
  const preset =
    variant === "porcelain" ? PBR_MATERIAL_PRESETS.porcelain_tile : PBR_MATERIAL_PRESETS.travertine_tile;
  const base = baseOverride ?? preset.baseHex;
  const cache = pbrStoreFor(gl);
  const key = `pbr-tile-${variant}-${base}-${sizeM}`;
  if (cache.has(key)) return cache.get(key)!;

  const S = 512;
  const [cAlb, gAlb] = makeCanvas(S);
  const [cBmp, gBmp] = makeCanvas(S);
  const [cRgh, gRgh] = makeCanvas(S);
  const r = rng(variant === "porcelain" ? 19 : 3);
  const n = 2;
  const t = S / n;

  // Recessed matte grout fill
  gAlb.fillStyle = shadeHex(base, -0.14);
  gAlb.fillRect(0, 0, S, S);
  gBmp.fillStyle = gray(38);
  gBmp.fillRect(0, 0, S, S);
  gRgh.fillStyle = gray(Math.round((preset.groutRoughness ?? 0.93) * 255));
  gRgh.fillRect(0, 0, S, S);

  const groutPx = 4;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const tx = i * t + groutPx / 2;
      const ty = j * t + groutPx / 2;
      const tw = t - groutPx;
      const th = t - groutPx;

      gAlb.fillStyle = shadeHex(base, (r() - 0.5) * 0.032);
      gAlb.fillRect(tx, ty, tw, th);
      gBmp.fillStyle = gray(222);
      gBmp.fillRect(tx, ty, tw, th);
      const tileRoughByte = Math.round((preset.roughnessRange[0] + r() * 0.08) * 255);
      gRgh.fillStyle = gray(tileRoughByte);
      gRgh.fillRect(tx, ty, tw, th);

      // Soft mineral clouds & micro-veining
      gAlb.save();
      gAlb.beginPath();
      gAlb.rect(tx, ty, tw, th);
      gAlb.clip();
      for (let m = 0; m < 10; m++) {
        const vx = tx + r() * tw;
        const vy = ty + r() * th;
        const rad = 18 + r() * 52;
        const grad = gAlb.createRadialGradient(vx, vy, 2, vx, vy, rad);
        grad.addColorStop(0, shadeHex(base, (r() - 0.5) * 0.06));
        grad.addColorStop(1, hexToRgba(base, 0));
        gAlb.globalAlpha = 0.22;
        gAlb.fillStyle = grad;
        gAlb.fillRect(tx, ty, tw, th);
      }
      // Subtle travertine / porcelain veins
      const veinCount = variant === "travertine" ? 12 : 6;
      for (let k = 0; k < veinCount; k++) {
        const y0 = ty + r() * th;
        gAlb.globalAlpha = variant === "travertine" ? 0.11 : 0.07;
        gAlb.strokeStyle = shadeHex(base, -0.22 - r() * 0.06);
        gAlb.lineWidth = 0.9 + r() * 1.6;
        gAlb.beginPath();
        gAlb.moveTo(tx, y0);
        gAlb.bezierCurveTo(
          tx + tw * 0.35,
          y0 + (r() - 0.5) * 26,
          tx + tw * 0.7,
          y0 + (r() - 0.5) * 26,
          tx + tw,
          y0 + (r() - 0.5) * 18,
        );
        gAlb.stroke();
        // Micro-pit / vein subtle bump & roughness modulation
        gBmp.globalAlpha = 0.22;
        gBmp.strokeStyle = gray(185);
        gBmp.lineWidth = 1;
        gBmp.beginPath();
        gBmp.moveTo(tx, y0);
        gBmp.lineTo(tx + tw, y0 + (r() - 0.5) * 14);
        gBmp.stroke();
      }
      gAlb.restore();
      gBmp.globalAlpha = 1;
    }
  }

  const rep = 1 / (sizeM * n);
  const set: PbrTextureSet = {
    map: wrapTexture(cAlb, rep, rep, true),
    bumpMap: wrapTexture(cBmp, rep, rep, false),
    roughnessMap: wrapTexture(cRgh, rep, rep, false),
    bumpScale: preset.bumpScale,
    roughness: preset.roughnessScalar,
    metalness: preset.metalness,
    envMapIntensity: preset.envMapIntensity,
  };
  cache.set(key, set);
  return set;
}

/**
 * Parameterized procedural floor texture driven by a room's exact RoomFloorTiling spec:
 * accurate tileW × tileH aspect ratio, straight / brick (1/2) / stagger_369 (1/3) / diagonal (45°),
 * grout width & colour, material veining/wood grain, and world-metre UV repeat + origin offset.
 */
export function tilingTexture(spec: RoomFloorTiling, gl?: THREE.WebGLRenderer): THREE.Texture {
  return pbrTilingSet(spec, gl).map;
}

/** Matched PBR Albedo + Bump + Roughness triplet synced to a room's exact RoomFloorTiling spec. */
export function pbrTilingSet(spec: RoomFloorTiling, gl?: THREE.WebGLRenderer): PbrTextureSet {
  const cache = pbrStoreFor(gl);
  const ox = Math.round((spec.originX ?? 0) * 1000) / 1000;
  const oz = Math.round((spec.originZ ?? 0) * 1000) / 1000;
  const rotDeg = spec.rotationDeg ?? 0;
  const key = `pbr-tiling-${spec.material}-${spec.tileW}x${spec.tileH}-${spec.pattern}-${spec.groutMm}-${spec.groutColor}-${spec.color}-${ox}-${oz}-${rotDeg}`;
  if (cache.has(key)) return cache.get(key)!;

  const tileWm = Math.max(0.05, spec.tileW / 1000);
  const tileHm = Math.max(0.05, spec.tileH / 1000);
  const groutM = Math.max(0, spec.groutMm) / 1000;
  const stepX = tileWm + groutM;
  const stepY = tileHm + groutM;

  const cols = spec.pattern === "stagger_369" ? 3 : 2;
  const rows = spec.pattern === "stagger_369" ? 3 : 2;
  const periodX = cols * stepX;
  const periodY = rows * stepY;

  const maxPx = 1024;
  const aspect = periodX / periodY;
  const W = aspect >= 1 ? maxPx : Math.max(256, Math.round(maxPx * aspect));
  const H = aspect >= 1 ? Math.max(256, Math.round(maxPx / aspect)) : maxPx;

  const [cAlb, gAlb] = makeCanvas(W, H);
  const [cBmp, gBmp] = makeCanvas(W, H);
  const [cRgh, gRgh] = makeCanvas(W, H);

  const seed = Math.abs(
    spec.tileW * 31 + spec.tileH * 17 + spec.color.split("").reduce((a, ch) => a * 33 + ch.charCodeAt(0), 7),
  );
  const r = rng(seed);

  // Recessed matte grout background across all 3 maps
  gAlb.fillStyle = spec.groutColor || "#cfc9be";
  gAlb.fillRect(0, 0, W, H);
  gBmp.fillStyle = gray(36);
  gBmp.fillRect(0, 0, W, H);
  gRgh.fillStyle = gray(242);
  gRgh.fillRect(0, 0, W, H);

  const cellW = W / cols;
  const cellH = H / rows;
  const groutPxX = Math.max(spec.groutMm > 0 ? 2 : 0, (groutM / periodX) * W);
  const groutPxY = Math.max(spec.groutMm > 0 ? 2 : 0, (groutM / periodY) * H);

  const tileBaseRough =
    spec.material === "wood" ? 165 : spec.material === "stone" ? 128 : 96;

  const drawTile = (x: number, y: number, w: number, h: number) => {
    const shade = (r() - 0.5) * (spec.material === "wood" ? 0.08 : 0.035);
    gAlb.fillStyle = shadeHex(spec.color, shade);
    gAlb.fillRect(x, y, w, h);

    gBmp.fillStyle = gray(222 + (r() - 0.5) * 10);
    gBmp.fillRect(x, y, w, h);

    gRgh.fillStyle = gray(tileBaseRough + (r() - 0.5) * 18);
    gRgh.fillRect(x, y, w, h);

    if (spec.material === "wood") {
      gAlb.save();
      gAlb.beginPath();
      gAlb.rect(x, y, w, h);
      gAlb.clip();
      gAlb.globalAlpha = 0.14;
      for (let k = 0; k < 14; k++) {
        gAlb.strokeStyle = shadeHex(spec.color, -0.14 - r() * 0.08);
        gAlb.lineWidth = 1 + r() * 1.4;
        gAlb.beginPath();
        const ly = y + r() * h;
        gAlb.moveTo(x, ly);
        gAlb.bezierCurveTo(x + w * 0.33, ly + (r() - 0.5) * 7, x + w * 0.66, ly + (r() - 0.5) * 7, x + w, ly + (r() - 0.5) * 5);
        gAlb.stroke();
        gBmp.globalAlpha = 0.25;
        gBmp.strokeStyle = gray(168);
        gBmp.beginPath();
        gBmp.moveTo(x, ly);
        gBmp.lineTo(x + w, ly);
        gBmp.stroke();
      }
      gAlb.restore();
      gBmp.globalAlpha = 1;
    } else if (spec.material === "stone") {
      gAlb.save();
      gAlb.beginPath();
      gAlb.rect(x, y, w, h);
      gAlb.clip();
      gAlb.globalAlpha = 0.16;
      for (let k = 0; k < 28; k++) {
        const fx = x + r() * w;
        const fy = y + r() * h;
        const fr = 1.5 + r() * 3.5;
        gAlb.fillStyle = shadeHex(spec.color, (r() - 0.55) * 0.32);
        gAlb.beginPath();
        gAlb.arc(fx, fy, fr, 0, Math.PI * 2);
        gAlb.fill();
        gBmp.globalAlpha = 0.2;
        gBmp.fillStyle = gray(185);
        gBmp.beginPath();
        gBmp.arc(fx, fy, fr, 0, Math.PI * 2);
        gBmp.fill();
      }
      gAlb.restore();
      gBmp.globalAlpha = 1;
    } else {
      gAlb.save();
      gAlb.beginPath();
      gAlb.rect(x, y, w, h);
      gAlb.clip();
      gAlb.globalAlpha = 0.075;
      for (let k = 0; k < 6; k++) {
        gAlb.strokeStyle = shadeHex(spec.color, -0.22);
        gAlb.lineWidth = 1 + r() * 1.2;
        gAlb.beginPath();
        gAlb.moveTo(x + r() * w, y + r() * h);
        gAlb.bezierCurveTo(x + r() * w, y + r() * h, x + r() * w, y + r() * h, x + r() * w, y + r() * h);
        gAlb.stroke();
      }
      gAlb.restore();
    }
  };

  for (let row = 0; row < rows; row++) {
    const frac = spec.pattern === "brick" ? (row % 2) * 0.5 : spec.pattern === "stagger_369" ? (row % 3) / 3 : 0;
    const shiftPx = frac * cellW;
    for (let col = -1; col <= cols; col++) {
      const tx = col * cellW + shiftPx + groutPxX / 2;
      const ty = row * cellH + groutPxY / 2;
      const tw = Math.max(2, cellW - groutPxX);
      const th = Math.max(2, cellH - groutPxY);
      if (tx + tw < 0 || tx > W) continue;
      drawTile(tx, ty, tw, th);
    }
  }

  const repX = 1 / periodX;
  const repY = 1 / periodY;
  const offset: [number, number] = [-ox / periodX, oz / periodY];
  const angleRad = ((spec.pattern === "diagonal" ? 45 : 0) + rotDeg) * (Math.PI / 180);

  const set: PbrTextureSet = {
    map: wrapTexture(cAlb, repX, repY, true, offset, angleRad),
    bumpMap: wrapTexture(cBmp, repX, repY, false, offset, angleRad),
    roughnessMap: wrapTexture(cRgh, repX, repY, false, offset, angleRad),
    bumpScale: spec.groutMm > 0 ? 0.016 : 0.008,
    roughness: spec.material === "wood" ? 0.72 : spec.material === "stone" ? 0.62 : 0.5,
    metalness: spec.material === "wood" ? 0.02 : 0.04,
    envMapIntensity: spec.material === "wood" ? 0.72 : 0.92,
  };
  cache.set(key, set);
  return set;
}

/** Procedural PBR wall finishes: micro-textured plaster, woven linen, architectural stripe, or fluted wood slats. */
export function pbrPlasterWall(
  baseHex = "#f6f3ee",
  wallpaper: "plain" | "linen" | "stripe" | "fluted" = "plain",
  lenM = 3,
  gl?: THREE.WebGLRenderer,
): PbrTextureSet {
  const cache = pbrStoreFor(gl);
  const repX = wallpaper === "stripe" ? Math.max(1, Math.round(lenM / 0.45)) : Math.max(1, Math.round(lenM / 1.4));
  const key = `pbr-wall-${wallpaper}-${baseHex}-${repX}`;
  if (cache.has(key)) return cache.get(key)!;

  const S = 256;
  const [cAlb, gAlb] = makeCanvas(S);
  const [cBmp, gBmp] = makeCanvas(S);
  const [cRgh, gRgh] = makeCanvas(S);
  const r = rng(wallpaper === "fluted" ? 77 : wallpaper === "linen" ? 31 : 13);

  if (wallpaper === "fluted") {
    const slats = 12;
    const sw = S / slats;
    for (let i = 0; i < slats; i++) {
      const sx = i * sw;
      const gradAlb = gAlb.createLinearGradient(sx, 0, sx + sw, 0);
      gradAlb.addColorStop(0, shadeHex(baseHex, -0.22));
      gradAlb.addColorStop(0.25, shadeHex(baseHex, 0.04));
      gradAlb.addColorStop(0.75, shadeHex(baseHex, -0.02));
      gradAlb.addColorStop(1, shadeHex(baseHex, -0.28));
      gAlb.fillStyle = gradAlb;
      gAlb.fillRect(sx, 0, sw, S);

      const gradBmp = gBmp.createLinearGradient(sx, 0, sx + sw, 0);
      gradBmp.addColorStop(0, gray(40));
      gradBmp.addColorStop(0.22, gray(235));
      gradBmp.addColorStop(0.78, gray(235));
      gradBmp.addColorStop(1, gray(40));
      gBmp.fillStyle = gradBmp;
      gBmp.fillRect(sx, 0, sw, S);

      gRgh.fillStyle = gray(168);
      gRgh.fillRect(sx + 2, 0, sw - 4, S);
      gRgh.fillStyle = gray(238);
      gRgh.fillRect(sx, 0, 2.5, S);
    }
    const preset = PBR_MATERIAL_PRESETS.fluted_wood_slats;
    const set: PbrTextureSet = {
      map: wrapTexture(cAlb, Math.max(1, Math.round(lenM / 0.6)), 2, true),
      bumpMap: wrapTexture(cBmp, Math.max(1, Math.round(lenM / 0.6)), 2, false),
      roughnessMap: wrapTexture(cRgh, Math.max(1, Math.round(lenM / 0.6)), 2, false),
      bumpScale: preset.bumpScale,
      roughness: preset.roughnessScalar,
      metalness: preset.metalness,
      envMapIntensity: preset.envMapIntensity,
    };
    cache.set(key, set);
    return set;
  }

  gAlb.fillStyle = baseHex;
  gAlb.fillRect(0, 0, S, S);
  gBmp.fillStyle = gray(196);
  gBmp.fillRect(0, 0, S, S);
  gRgh.fillStyle = gray(224);
  gRgh.fillRect(0, 0, S, S);

  if (wallpaper === "stripe") {
    for (let x = 0; x < S; x += 64) {
      gAlb.fillStyle = shadeHex(baseHex, -0.048);
      gAlb.fillRect(x + 8, 0, 22, S);
      gAlb.fillStyle = shadeHex(baseHex, 0.025);
      gAlb.fillRect(x + 31, 0, 3, S);
      gRgh.fillStyle = gray(205);
      gRgh.fillRect(x + 8, 0, 22, S);
      gBmp.fillStyle = gray(212);
      gBmp.fillRect(x + 8, 0, 22, S);
    }
  } else if (wallpaper === "linen") {
    const imgAlb = gAlb.getImageData(0, 0, S, S);
    const imgBmp = gBmp.getImageData(0, 0, S, S);
    const imgRgh = gRgh.getImageData(0, 0, S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const idx = (y * S + x) * 4;
        const weave = ((x % 4 === 0 ? 1 : 0) ^ (y % 4 === 0 ? 1 : 0)) ? 10 : -8;
        const n = (r() - 0.5) * 14 + weave;
        imgAlb.data[idx] = Math.max(0, Math.min(255, imgAlb.data[idx] + n * 0.6));
        imgAlb.data[idx + 1] = Math.max(0, Math.min(255, imgAlb.data[idx + 1] + n * 0.6));
        imgAlb.data[idx + 2] = Math.max(0, Math.min(255, imgAlb.data[idx + 2] + n * 0.6));
        const b = Math.max(80, Math.min(245, 190 + n * 2.1));
        imgBmp.data[idx] = imgBmp.data[idx + 1] = imgBmp.data[idx + 2] = b;
        const rg = Math.max(195, Math.min(252, 232 - weave));
        imgRgh.data[idx] = imgRgh.data[idx + 1] = imgRgh.data[idx + 2] = rg;
      }
    }
    gAlb.putImageData(imgAlb, 0, 0);
    gBmp.putImageData(imgBmp, 0, 0);
    gRgh.putImageData(imgRgh, 0, 0);
  } else {
    // Micro-textured matte plaster (subtle Venetian trowel modulation + ultra-fine mineral grain)
    gAlb.save();
    gAlb.globalAlpha = 0.24;
    for (let k = 0; k < 20; k++) {
      const cx = r() * S;
      const cy = r() * S;
      const rad = 28 + r() * 60;
      const g = gAlb.createRadialGradient(cx, cy, 4, cx, cy, rad);
      g.addColorStop(0, shadeHex(baseHex, (r() - 0.5) * 0.018));
      g.addColorStop(1, hexToRgba(baseHex, 0));
      gAlb.fillStyle = g;
      gAlb.fillRect(0, 0, S, S);
    }
    gAlb.restore();
    const imgBmp = gBmp.getImageData(0, 0, S, S);
    const imgRgh = gRgh.getImageData(0, 0, S, S);
    for (let i = 0; i < imgBmp.data.length; i += 4) {
      const n = (r() - 0.5) * 24;
      const b = Math.max(140, Math.min(240, 196 + n));
      const rg = Math.max(200, Math.min(250, 228 + n * 0.6));
      imgBmp.data[i] = imgBmp.data[i + 1] = imgBmp.data[i + 2] = b;
      imgRgh.data[i] = imgRgh.data[i + 1] = imgRgh.data[i + 2] = rg;
    }
    gBmp.putImageData(imgBmp, 0, 0);
    gRgh.putImageData(imgRgh, 0, 0);
  }

  const preset = PBR_MATERIAL_PRESETS.plaster_wall;
  const set: PbrTextureSet = {
    map: wrapTexture(cAlb, repX, 2, true),
    bumpMap: wrapTexture(cBmp, repX, 2, false),
    roughnessMap: wrapTexture(cRgh, repX, 2, false),
    bumpScale: wallpaper === "linen" ? 0.012 : preset.bumpScale,
    roughness: preset.roughnessScalar,
    metalness: 0,
    envMapIntensity: preset.envMapIntensity,
  };
  cache.set(key, set);
  return set;
}

/** Tactile bouclé / woven fabric PBR triplet for sofas, beds, chairs, and rugs. */
export function pbrFabricSet(base: string, coarse = false, gl?: THREE.WebGLRenderer): PbrTextureSet {
  const cache = pbrStoreFor(gl);
  const key = `pbr-fabric-${base}-${coarse}`;
  if (cache.has(key)) return cache.get(key)!;

  const S = 256;
  const [cAlb, gAlb] = makeCanvas(S);
  const [cBmp, gBmp] = makeCanvas(S);
  const [cRgh, gRgh] = makeCanvas(S);
  gAlb.fillStyle = base;
  gAlb.fillRect(0, 0, S, S);
  const imgAlb = gAlb.getImageData(0, 0, S, S);
  const imgBmp = gBmp.createImageData(S, S);
  const imgRgh = gRgh.createImageData(S, S);
  const r = rng(coarse ? 17 : 5);
  const amp = coarse ? 28 : 16;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const idx = (y * S + x) * 4;
      const loop = (((x >> (coarse ? 1 : 0)) + (y >> (coarse ? 1 : 0))) & 1) === 0 ? 5 : -5;
      const n = (r() - 0.5) * amp + loop;
      imgAlb.data[idx] = Math.max(0, Math.min(255, imgAlb.data[idx] + n));
      imgAlb.data[idx + 1] = Math.max(0, Math.min(255, imgAlb.data[idx + 1] + n));
      imgAlb.data[idx + 2] = Math.max(0, Math.min(255, imgAlb.data[idx + 2] + n));
      const b = Math.max(40, Math.min(250, 165 + n * 3.1));
      imgBmp.data[idx] = imgBmp.data[idx + 1] = imgBmp.data[idx + 2] = b;
      imgBmp.data[idx + 3] = 255;
      const rg = Math.max(212, Math.min(255, 240 - loop * 1.5));
      imgRgh.data[idx] = imgRgh.data[idx + 1] = imgRgh.data[idx + 2] = rg;
      imgRgh.data[idx + 3] = 255;
    }
  }
  gAlb.putImageData(imgAlb, 0, 0);
  gBmp.putImageData(imgBmp, 0, 0);
  gRgh.putImageData(imgRgh, 0, 0);

  const rep = coarse ? 3 : 2;
  const preset = PBR_MATERIAL_PRESETS.boucle_fabric;
  const set: PbrTextureSet = {
    map: wrapTexture(cAlb, rep, rep, true),
    bumpMap: wrapTexture(cBmp, rep, rep, false),
    roughnessMap: wrapTexture(cRgh, rep, rep, false),
    bumpScale: coarse ? 0.022 : preset.bumpScale,
    roughness: preset.roughnessScalar,
    metalness: 0,
    envMapIntensity: preset.envMapIntensity,
  };
  cache.set(key, set);
  return set;
}

/** Furniture solid-wood PBR triplet (matched grain albedo + bump + satin roughness). */
export function pbrWoodGrainSet(base: string, gl?: THREE.WebGLRenderer): PbrTextureSet {
  const cache = pbrStoreFor(gl);
  const key = `pbr-grain-${base}`;
  if (cache.has(key)) return cache.get(key)!;

  const S = 512;
  const [cAlb, gAlb] = makeCanvas(S);
  const [cBmp, gBmp] = makeCanvas(S);
  const [cRgh, gRgh] = makeCanvas(S);
  const r = rng(11);

  gAlb.fillStyle = base;
  gAlb.fillRect(0, 0, S, S);
  gBmp.fillStyle = gray(205);
  gBmp.fillRect(0, 0, S, S);
  gRgh.fillStyle = gray(142);
  gRgh.fillRect(0, 0, S, S);

  for (let k = 0; k < 64; k++) {
    const y = r() * S;
    const cy1 = y + (r() - 0.5) * 30;
    const cy2 = y + (r() - 0.5) * 30;
    const ey = y + (r() - 0.5) * 20;
    const lw = 1 + r() * 2.8;

    gAlb.globalAlpha = 0.06 + r() * 0.08;
    gAlb.strokeStyle = shadeHex(base, -0.15 - r() * 0.1);
    gAlb.lineWidth = lw;
    gAlb.beginPath();
    gAlb.moveTo(0, y);
    gAlb.bezierCurveTo(S * 0.3, cy1, S * 0.7, cy2, S, ey);
    gAlb.stroke();

    gBmp.globalAlpha = 0.28;
    gBmp.strokeStyle = gray(158);
    gBmp.lineWidth = lw * 0.8;
    gBmp.beginPath();
    gBmp.moveTo(0, y);
    gBmp.bezierCurveTo(S * 0.3, cy1, S * 0.7, cy2, S, ey);
    gBmp.stroke();

    gRgh.globalAlpha = 0.25;
    gRgh.strokeStyle = gray(188);
    gRgh.lineWidth = lw;
    gRgh.beginPath();
    gRgh.moveTo(0, y);
    gRgh.bezierCurveTo(S * 0.3, cy1, S * 0.7, cy2, S, ey);
    gRgh.stroke();
  }

  const set: PbrTextureSet = {
    map: wrapTexture(cAlb, 1, 1, true),
    bumpMap: wrapTexture(cBmp, 1, 1, false),
    roughnessMap: wrapTexture(cRgh, 1, 1, false),
    bumpScale: 0.008,
    roughness: 0.58,
    metalness: 0.02,
    envMapIntensity: 0.85,
  };
  cache.set(key, set);
  return set;
}

/** Soft radial contact grounding shadow texture rendered subtly beneath furniture pieces. */
export function contactShadowTexture(gl?: THREE.WebGLRenderer): THREE.Texture {
  const cache = storeFor(gl);
  const key = "stage9-contact-shadow";
  if (cache.has(key)) return cache.get(key)!;
  const S = 128;
  const [c, g] = makeCanvas(S);
  const grad = g.createRadialGradient(S / 2, S / 2, S * 0.08, S / 2, S / 2, S * 0.49);
  grad.addColorStop(0, "rgba(15, 23, 42, 0.34)");
  grad.addColorStop(0.55, "rgba(15, 23, 42, 0.16)");
  grad.addColorStop(1, "rgba(15, 23, 42, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  cache.set(key, t);
  return t;
}

// ---------------- Item #168: Single-Surface Material Brush & Chevron/Herringbone PBR Generator ----------------

/**
 * High-precision procedural Canvas PBR triplet (albedo + bump + roughness) for all
 * Kujiale-grade single-surface wall paints, feature walls, and Chevron / Herringbone / Designer floors.
 * Zero external image dependencies, cached per WebGLRenderer for steady 60fps.
 */
export function pbrSurfaceMaterial(
  spec: SurfaceMaterialSpec,
  widthM = 2.4,
  heightM = 2.6,
  gl?: THREE.WebGLRenderer,
): PbrTextureSet {
  const cache = pbrStoreFor(gl);
  const repX = spec.target === "floor"
    ? (spec.pattern === "large_tile_750x1500" ? 1 / 1.5 : spec.pattern === "checkerboard" ? 1 / 0.6 : spec.pattern === "terrazzo" ? 1 / 1.2 : 1 / 1.15)
    : Math.max(1, Math.round(widthM / (spec.pattern === "fluted_wood" ? 0.65 : spec.pattern === "french_moulding" ? 1.2 : spec.pattern === "sintered_marble" ? 2.4 : 1.3)));
  const repY = spec.target === "floor"
    ? (spec.pattern === "large_tile_750x1500" ? 1 / 1.5 : spec.pattern === "checkerboard" ? 1 / 0.6 : spec.pattern === "terrazzo" ? 1 / 1.2 : 1 / 1.15)
    : (spec.pattern === "french_moulding" || spec.pattern === "sintered_marble" ? 1 : Math.max(1, Math.round(heightM / 1.3)));

  const key = `pbr-surf-${spec.id}-${repX.toFixed(2)}-${repY.toFixed(2)}`;
  if (cache.has(key)) return cache.get(key)!;

  // Reuse optimized plaster / fluted / fabric generators for simple wall materials
  if (spec.pattern === "matte_paint") {
    const base = pbrPlasterWall(spec.swatchHex, "plain", widthM, gl);
    cache.set(key, base);
    return base;
  }
  if (spec.pattern === "fluted_wood") {
    const base = pbrPlasterWall(spec.swatchHex, "fluted", widthM, gl);
    cache.set(key, base);
    return base;
  }
  if (spec.pattern === "warm_fabric") {
    const base = pbrPlasterWall(spec.swatchHex, "linen", widthM, gl);
    cache.set(key, base);
    return base;
  }

  const S = spec.target === "floor" || spec.pattern === "sintered_marble" ? 512 : 512;
  const [cAlb, gAlb] = makeCanvas(S);
  const [cBmp, gBmp] = makeCanvas(S);
  const [cRgh, gRgh] = makeCanvas(S);
  const seed = [...spec.id].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 19);
  const r = rng(seed);
  const baseHex = spec.swatchHex;
  const secHex = spec.secondaryHex ?? shadeHex(baseHex, -0.14);

  let bumpScale = 0.014;
  let roughness = 0.68;
  let metalness = 0.02;
  let envMapIntensity = 0.85;

  if (spec.pattern === "chevron_wood") {
    // True French Chevron (45° V-shaped interlocking parquet columns meeting on crisp vertical spines)
    const cols = 4; // 2 V-pairs across tile width
    const rows = 8;
    const colW = S / cols;
    const rowH = S / rows;
    gAlb.fillStyle = shadeHex(baseHex, -0.22);
    gAlb.fillRect(0, 0, S, S);
    gBmp.fillStyle = gray(48);
    gBmp.fillRect(0, 0, S, S);
    gRgh.fillStyle = gray(236);
    gRgh.fillRect(0, 0, S, S);

    for (let c = 0; c < cols; c++) {
      const slope = c % 2 === 0 ? 1 : -1;
      const x0 = c * colW;
      const x1 = x0 + colW;
      for (let row = -2; row <= rows + 2; row++) {
        const yBase = row * rowH;
        const yLeft = slope > 0 ? yBase : yBase + colW * 0.58;
        const yRight = slope > 0 ? yBase + colW * 0.58 : yBase;
        const tone = (r() - 0.5) * 0.11;
        const plankColor = shadeHex(baseHex, tone);
        const rghByte = Math.round((0.46 + r() * 0.16) * 255);

        const tracePoly = (ctx: CanvasRenderingContext2D) => {
          ctx.beginPath();
          ctx.moveTo(x0, yLeft);
          ctx.lineTo(x1, yRight);
          ctx.lineTo(x1, yRight + rowH);
          ctx.lineTo(x0, yLeft + rowH);
          ctx.closePath();
        };

        gAlb.save();
        tracePoly(gAlb);
        gAlb.fillStyle = plankColor;
        gAlb.fill();
        gAlb.clip();
        // Diagonal wood grain fibers aligned to the 45° chevron plank angle
        for (let k = 0; k < 10; k++) {
          const frac = (k + 0.3 + r() * 0.4) / 10;
          const gyL = yLeft + frac * rowH;
          const gyR = yRight + frac * rowH;
          gAlb.globalAlpha = 0.14 + r() * 0.08;
          gAlb.strokeStyle = shadeHex(baseHex, -0.18 - r() * 0.08);
          gAlb.lineWidth = 1 + r() * 1.4;
          gAlb.beginPath();
          gAlb.moveTo(x0, gyL);
          gAlb.lineTo(x1, gyR + (r() - 0.5) * 3);
          gAlb.stroke();
        }
        gAlb.restore();

        tracePoly(gBmp);
        gBmp.fillStyle = gray(212 + (r() - 0.5) * 16);
        gBmp.fill();
        tracePoly(gRgh);
        gRgh.fillStyle = gray(rghByte);
        gRgh.fill();

        // Crisp beveled V-groove seam
        tracePoly(gAlb);
        gAlb.strokeStyle = shadeHex(baseHex, -0.26);
        gAlb.lineWidth = 2.2;
        gAlb.stroke();
        tracePoly(gBmp);
        gBmp.strokeStyle = gray(42);
        gBmp.lineWidth = 2.6;
        gBmp.stroke();
        tracePoly(gRgh);
        gRgh.strokeStyle = gray(245);
        gRgh.lineWidth = 2.4;
        gRgh.stroke();
      }
    }
    bumpScale = 0.018;
    roughness = 0.52;
    envMapIntensity = 0.88;
  } else if (spec.pattern === "herringbone_wood") {
    // Classic 90° interlocking Herringbone parquet
    const set = pbrWoodFloor("herringbone", baseHex, gl);
    cache.set(key, set);
    return set;
  } else if (spec.pattern === "large_tile_750x1500") {
    // 750×1500mm rectified soft-matte porcelain slabs (2 rows × 1 col per 1.5m×1.5m tile)
    gAlb.fillStyle = baseHex;
    gAlb.fillRect(0, 0, S, S);
    gBmp.fillStyle = gray(210);
    gBmp.fillRect(0, 0, S, S);
    gRgh.fillStyle = gray(142);
    gRgh.fillRect(0, 0, S, S);

    // Subtle matte mineral stone clouding
    for (let k = 0; k < 28; k++) {
      const cx = r() * S;
      const cy = r() * S;
      const rad = 35 + r() * 90;
      const grad = gAlb.createRadialGradient(cx, cy, 4, cx, cy, rad);
      grad.addColorStop(0, shadeHex(baseHex, (r() - 0.5) * 0.04));
      grad.addColorStop(1, hexToRgba(baseHex, 0));
      gAlb.fillStyle = grad;
      gAlb.fillRect(0, 0, S, S);
    }

    // 2 horizontal slabs (1500mm × 750mm) with 1/2 staggered vertical joint
    const slabH = S / 2;
    const drawGrout = (x1: number, y1: number, x2: number, y2: number) => {
      gAlb.strokeStyle = shadeHex(baseHex, -0.14);
      gAlb.lineWidth = 2;
      gAlb.beginPath(); gAlb.moveTo(x1, y1); gAlb.lineTo(x2, y2); gAlb.stroke();
      gBmp.strokeStyle = gray(70);
      gBmp.lineWidth = 2.4;
      gBmp.beginPath(); gBmp.moveTo(x1, y1); gBmp.lineTo(x2, y2); gBmp.stroke();
      gRgh.strokeStyle = gray(232);
      gRgh.lineWidth = 2.4;
      gRgh.beginPath(); gRgh.moveTo(x1, y1); gRgh.lineTo(x2, y2); gRgh.stroke();
    };
    drawGrout(0, 1, S, 1);
    drawGrout(0, slabH, S, slabH);
    drawGrout(1, 0, 1, slabH);
    drawGrout(S / 2, slabH, S / 2, S);

    bumpScale = 0.01;
    roughness = 0.44;
    envMapIntensity = 0.96;
  } else if (spec.pattern === "terrazzo") {
    // Artisan speckled terrazzo (600×600mm tiles with multi-hue marble aggregate chips)
    gAlb.fillStyle = baseHex;
    gAlb.fillRect(0, 0, S, S);
    gBmp.fillStyle = gray(202);
    gBmp.fillRect(0, 0, S, S);
    gRgh.fillStyle = gray(148);
    gRgh.fillRect(0, 0, S, S);

    const chipPalette = ["#52525B", "#A8A29E", "#C27D5E", "#8B9D83", "#D6C5A9", "#F5F2EB", "#78716C"];
    for (let i = 0; i < 420; i++) {
      const cx = r() * S;
      const cy = r() * S;
      const rad = 2.5 + r() * 11;
      const sides = 4 + Math.floor(r() * 3);
      const col = chipPalette[Math.floor(r() * chipPalette.length)];
      const chipRough = Math.round((0.28 + r() * 0.22) * 255);
      const traceChip = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        for (let s = 0; s < sides; s++) {
          const ang = (s / sides) * Math.PI * 2 + r() * 0.4;
          const rr = rad * (0.65 + r() * 0.45);
          const px = cx + Math.cos(ang) * rr;
          const py = cy + Math.sin(ang) * rr;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      };
      traceChip(gAlb);
      gAlb.fillStyle = col;
      gAlb.fill();
      traceChip(gRgh);
      gRgh.fillStyle = gray(chipRough);
      gRgh.fill();
      traceChip(gBmp);
      gBmp.fillStyle = gray(216);
      gBmp.fill();
    }
    // 2×2 600mm grout grid
    for (const pos of [1, S / 2]) {
      gAlb.strokeStyle = shadeHex(baseHex, -0.15);
      gAlb.lineWidth = 2;
      gAlb.beginPath(); gAlb.moveTo(pos, 0); gAlb.lineTo(pos, S); gAlb.stroke();
      gAlb.beginPath(); gAlb.moveTo(0, pos); gAlb.lineTo(S, pos); gAlb.stroke();
      gBmp.strokeStyle = gray(75);
      gBmp.lineWidth = 2.4;
      gBmp.beginPath(); gBmp.moveTo(pos, 0); gBmp.lineTo(pos, S); gBmp.stroke();
      gBmp.beginPath(); gBmp.moveTo(0, pos); gBmp.lineTo(S, pos); gBmp.stroke();
    }
    bumpScale = 0.012;
    roughness = 0.48;
    envMapIntensity = 0.94;
  } else if (spec.pattern === "checkerboard") {
    // Vintage Black & White Checkerboard tiles (2×2 = 0.6m cycle => 300mm tiles)
    const half = S / 2;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const dark = (row + col) % 2 === 0;
        const fill = dark ? baseHex : secHex;
        gAlb.fillStyle = fill;
        gAlb.fillRect(col * half, row * half, half, half);
        // Subtle natural stone clouding inside each square
        gAlb.save();
        gAlb.globalAlpha = 0.08;
        for (let v = 0; v < 5; v++) {
          gAlb.strokeStyle = dark ? "#94A3B8" : "#9CA3AF";
          gAlb.lineWidth = 1.5 + r() * 2;
          gAlb.beginPath();
          gAlb.moveTo(col * half + r() * half, row * half + r() * half);
          gAlb.lineTo(col * half + r() * half, row * half + r() * half);
          gAlb.stroke();
        }
        gAlb.restore();
        gBmp.fillStyle = gray(215);
        gBmp.fillRect(col * half + 2, row * half + 2, half - 4, half - 4);
        gRgh.fillStyle = gray(dark ? 112 : 128);
        gRgh.fillRect(col * half + 2, row * half + 2, half - 4, half - 4);
      }
    }
    for (const pos of [1, half]) {
      gAlb.strokeStyle = "#8B857C";
      gAlb.lineWidth = 3;
      gAlb.beginPath(); gAlb.moveTo(pos, 0); gAlb.lineTo(pos, S); gAlb.stroke();
      gAlb.beginPath(); gAlb.moveTo(0, pos); gAlb.lineTo(S, pos); gAlb.stroke();
      gBmp.strokeStyle = gray(60);
      gBmp.lineWidth = 3;
      gBmp.beginPath(); gBmp.moveTo(pos, 0); gBmp.lineTo(pos, S); gBmp.stroke();
      gBmp.beginPath(); gBmp.moveTo(0, pos); gBmp.lineTo(S, pos); gBmp.stroke();
    }
    bumpScale = 0.014;
    roughness = 0.38;
    envMapIntensity = 1.02;
  } else if (spec.pattern === "microcement") {
    // Seamless Venetian trowel microcement
    gAlb.fillStyle = baseHex;
    gAlb.fillRect(0, 0, S, S);
    gBmp.fillStyle = gray(194);
    gBmp.fillRect(0, 0, S, S);
    gRgh.fillStyle = gray(210);
    gRgh.fillRect(0, 0, S, S);

    for (let k = 0; k < 42; k++) {
      const cx = r() * S;
      const cy = r() * S;
      const rad = 24 + r() * 88;
      const delta = (r() - 0.5) * 0.085;
      const g = gAlb.createRadialGradient(cx, cy, 4, cx, cy, rad);
      g.addColorStop(0, shadeHex(baseHex, delta));
      g.addColorStop(1, hexToRgba(baseHex, 0));
      gAlb.fillStyle = g;
      gAlb.fillRect(0, 0, S, S);

      const gb = gBmp.createRadialGradient(cx, cy, 2, cx, cy, rad * 0.8);
      gb.addColorStop(0, gray(194 + delta * 340));
      gb.addColorStop(1, "rgba(194,194,194,0)");
      gBmp.fillStyle = gb;
      gBmp.fillRect(0, 0, S, S);
    }
    bumpScale = 0.015;
    roughness = 0.82;
    envMapIntensity = 0.62;
  } else if (spec.pattern === "sintered_marble") {
    // Fishbelly White Calacatta sintered marble slab with golden-grey diagonal veining
    gAlb.fillStyle = baseHex;
    gAlb.fillRect(0, 0, S, S);
    gBmp.fillStyle = gray(222);
    gBmp.fillRect(0, 0, S, S);
    gRgh.fillStyle = gray(68);
    gRgh.fillRect(0, 0, S, S);

    // Broad cloudy marble veins
    for (let v = 0; v < 9; v++) {
      let x = -40 + r() * (S * 0.6);
      let y = r() * S;
      gAlb.save();
      gAlb.strokeStyle = v % 3 === 0 ? "rgba(182, 166, 138, 0.24)" : "rgba(148, 154, 162, 0.28)";
      gAlb.lineWidth = 8 + r() * 16;
      gAlb.lineCap = "round";
      gAlb.beginPath();
      gAlb.moveTo(x, y);
      for (let step = 0; step < 6; step++) {
        x += S * (0.14 + r() * 0.12);
        y += (r() - 0.38) * 95;
        gAlb.lineTo(x, y);
      }
      gAlb.stroke();
      // Fine sharp secondary mineral fissure
      gAlb.strokeStyle = "rgba(116, 122, 130, 0.36)";
      gAlb.lineWidth = 1.2 + r() * 1.4;
      gAlb.stroke();
      gAlb.restore();
    }
    // Bookmatched slab center seam
    gAlb.strokeStyle = "rgba(180, 178, 172, 0.45)";
    gAlb.lineWidth = 1.5;
    gAlb.beginPath(); gAlb.moveTo(S / 2, 0); gAlb.lineTo(S / 2, S); gAlb.stroke();

    bumpScale = 0.005;
    roughness = 0.22;
    metalness = 0.04;
    envMapIntensity = 1.18;
  } else if (spec.pattern === "french_moulding") {
    // Parisian gypsum double-frame wainscoting wall panels
    gAlb.fillStyle = baseHex;
    gAlb.fillRect(0, 0, S, S);
    gBmp.fillStyle = gray(185);
    gBmp.fillRect(0, 0, S, S);
    gRgh.fillStyle = gray(212);
    gRgh.fillRect(0, 0, S, S);

    const drawMouldingBox = (x: number, y: number, w: number, h: number) => {
      // Outer raised trim shadow + highlight
      gAlb.strokeStyle = shadeHex(baseHex, -0.14);
      gAlb.lineWidth = 7;
      gAlb.strokeRect(x + 2, y + 2, w, h);
      gAlb.strokeStyle = shadeHex(baseHex, 0.06);
      gAlb.lineWidth = 5;
      gAlb.strokeRect(x, y, w, h);
      // Inner delicate trim
      gAlb.strokeStyle = shadeHex(baseHex, -0.11);
      gAlb.lineWidth = 3;
      gAlb.strokeRect(x + 14, y + 14, w - 28, h - 28);

      gBmp.strokeStyle = gray(248);
      gBmp.lineWidth = 8;
      gBmp.strokeRect(x, y, w, h);
      gBmp.strokeStyle = gray(235);
      gBmp.lineWidth = 4;
      gBmp.strokeRect(x + 14, y + 14, w - 28, h - 28);
    };

    // Upper tall panel + lower dado chair-rail panel
    drawMouldingBox(28, 30, S - 56, S * 0.56);
    drawMouldingBox(28, S * 0.66, S - 56, S * 0.26);
    // Horizontal chair rail
    gAlb.fillStyle = shadeHex(baseHex, 0.04);
    gAlb.fillRect(0, S * 0.61, S, 10);
    gAlb.fillStyle = shadeHex(baseHex, -0.13);
    gAlb.fillRect(0, S * 0.61 + 10, S, 4);
    gBmp.fillStyle = gray(248);
    gBmp.fillRect(0, S * 0.61, S, 12);

    bumpScale = 0.022;
    roughness = 0.78;
    envMapIntensity = 0.68;
  } else if (spec.pattern === "vintage_brick") {
    // Running-bond vintage red clay brick with recessed lime mortar
    gAlb.fillStyle = secHex;
    gAlb.fillRect(0, 0, S, S);
    gBmp.fillStyle = gray(55);
    gBmp.fillRect(0, 0, S, S);
    gRgh.fillStyle = gray(244);
    gRgh.fillRect(0, 0, S, S);

    const rows = 10;
    const cols = 4;
    const bh = S / rows;
    const bw = S / cols;
    const mortar = 5;
    for (let row = 0; row < rows; row++) {
      const offset = (row % 2) * (bw * 0.5);
      for (let col = -1; col <= cols; col++) {
        const bx = col * bw + offset + mortar / 2;
        const by = row * bh + mortar / 2;
        const tone = (r() - 0.5) * 0.16;
        gAlb.fillStyle = shadeHex(baseHex, tone);
        gAlb.fillRect(bx, by, bw - mortar, bh - mortar);
        // Subtle weathered kiln speckles
        for (let sp = 0; sp < 6; sp++) {
          gAlb.fillStyle = shadeHex(baseHex, tone + (r() - 0.5) * 0.14);
          gAlb.fillRect(bx + r() * (bw - mortar - 6), by + r() * (bh - mortar - 4), 5 + r() * 8, 3 + r() * 4);
        }
        gBmp.fillStyle = gray(205 + (r() - 0.5) * 28);
        gBmp.fillRect(bx + 1, by + 1, bw - mortar - 2, bh - mortar - 2);
        gRgh.fillStyle = gray(218 + (r() - 0.5) * 20);
        gRgh.fillRect(bx + 1, by + 1, bw - mortar - 2, bh - mortar - 2);
      }
    }
    bumpScale = 0.026;
    roughness = 0.88;
    envMapIntensity = 0.52;
  }

  const set: PbrTextureSet = {
    map: wrapTexture(cAlb, repX, repY, true),
    bumpMap: wrapTexture(cBmp, repX, repY, false),
    roughnessMap: wrapTexture(cRgh, repX, repY, false),
    bumpScale,
    roughness,
    metalness,
    envMapIntensity,
  };
  cache.set(key, set);
  return set;
}

/**
 * Bare-shell stage (1. 毛坯) realistic troweled cement screed floor PBR set.
 * Distinct from X-Ray blueprint grid: authentic matte grey concrete slab with trowel clouds,
 * fine mineral aggregate speckle, and faint screed control joints.
 */
export function pbrBareConcreteFloor(gl?: THREE.WebGLRenderer): PbrTextureSet {
  const key = "pbr:bare-concrete-floor:v1";
  const cache = pbrStoreFor(gl);
  const hit = cache.get(key);
  if (hit) return hit;

  const S = 512;
  const r = rng(918273);
  const baseHex = "#b3b0a9";
  const [cAlb, gAlb] = makeCanvas(S);
  const [cBmp, gBmp] = makeCanvas(S);
  const [cRgh, gRgh] = makeCanvas(S);

  gAlb.fillStyle = baseHex;
  gAlb.fillRect(0, 0, S, S);
  gBmp.fillStyle = gray(184);
  gBmp.fillRect(0, 0, S, S);
  gRgh.fillStyle = gray(232);
  gRgh.fillRect(0, 0, S, S);

  // Subtle hand-troweled cement moisture/density patches
  for (let k = 0; k < 56; k++) {
    const cx = r() * S;
    const cy = r() * S;
    const rad = 28 + r() * 96;
    const delta = (r() - 0.5) * 0.11;
    const ga = gAlb.createRadialGradient(cx, cy, 4, cx, cy, rad);
    ga.addColorStop(0, shadeHex(baseHex, delta));
    ga.addColorStop(1, hexToRgba(baseHex, 0));
    gAlb.fillStyle = ga;
    gAlb.fillRect(0, 0, S, S);

    const gb = gBmp.createRadialGradient(cx, cy, 2, cx, cy, rad * 0.85);
    gb.addColorStop(0, gray(184 + delta * 360));
    gb.addColorStop(1, "rgba(184,184,184,0)");
    gBmp.fillStyle = gb;
    gBmp.fillRect(0, 0, S, S);
  }

  // Fine mineral aggregate speckle & micro pits
  for (let i = 0; i < 2400; i++) {
    const x = r() * S;
    const y = r() * S;
    const sz = 1 + r() * 2.2;
    const dark = r() > 0.42;
    gAlb.fillStyle = dark ? "rgba(82, 80, 76, 0.16)" : "rgba(235, 232, 226, 0.14)";
    gAlb.fillRect(x, y, sz, sz);
    gBmp.fillStyle = dark ? gray(140) : gray(215);
    gBmp.fillRect(x, y, sz, sz);
  }

  // Faint concrete screed expansion hairline joint (repeats every 1.8m)
  gAlb.strokeStyle = "rgba(92, 90, 86, 0.22)";
  gAlb.lineWidth = 1.5;
  gAlb.beginPath();
  gAlb.moveTo(1, 0);
  gAlb.lineTo(1, S);
  gAlb.moveTo(0, 1);
  gAlb.lineTo(S, 1);
  gAlb.stroke();

  const rep = 1 / 1.8;
  const set: PbrTextureSet = {
    map: wrapTexture(cAlb, rep, rep, true),
    bumpMap: wrapTexture(cBmp, rep, rep, false),
    roughnessMap: wrapTexture(cRgh, rep, rep, false),
    bumpScale: 0.022,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.24,
  };
  cache.set(key, set);
  return set;
}

/**
 * Bare-shell stage (1. 毛坯) raw cement-mortar wall plaster PBR set.
 */
export function pbrBareConcreteWall(wallLen: number, gl?: THREE.WebGLRenderer): PbrTextureSet {
  const repX = Math.max(1, Math.round(wallLen / 1.6));
  const key = `pbr:bare-concrete-wall:${repX}:v1`;
  const cache = pbrStoreFor(gl);
  const hit = cache.get(key);
  if (hit) return hit;

  const S = 512;
  const r = rng(445566);
  const baseHex = "#c7c4be";
  const [cAlb, gAlb] = makeCanvas(S);
  const [cBmp, gBmp] = makeCanvas(S);
  const [cRgh, gRgh] = makeCanvas(S);

  gAlb.fillStyle = baseHex;
  gAlb.fillRect(0, 0, S, S);
  gBmp.fillStyle = gray(190);
  gBmp.fillRect(0, 0, S, S);
  gRgh.fillStyle = gray(238);
  gRgh.fillRect(0, 0, S, S);

  for (let k = 0; k < 44; k++) {
    const cx = r() * S;
    const cy = r() * S;
    const rad = 26 + r() * 88;
    const delta = (r() - 0.5) * 0.095;
    const ga = gAlb.createRadialGradient(cx, cy, 4, cx, cy, rad);
    ga.addColorStop(0, shadeHex(baseHex, delta));
    ga.addColorStop(1, hexToRgba(baseHex, 0));
    gAlb.fillStyle = ga;
    gAlb.fillRect(0, 0, S, S);
  }

  for (let i = 0; i < 1600; i++) {
    const x = r() * S;
    const y = r() * S;
    const sz = 1 + r() * 1.8;
    gAlb.fillStyle = r() > 0.5 ? "rgba(96, 94, 90, 0.12)" : "rgba(240, 238, 232, 0.12)";
    gAlb.fillRect(x, y, sz, sz);
  }

  const set: PbrTextureSet = {
    map: wrapTexture(cAlb, repX, 1.4, true),
    bumpMap: wrapTexture(cBmp, repX, 1.4, false),
    roughnessMap: wrapTexture(cRgh, repX, 1.4, false),
    bumpScale: 0.018,
    roughness: 0.95,
    metalness: 0.01,
    envMapIntensity: 0.22,
  };
  cache.set(key, set);
  return set;
}
