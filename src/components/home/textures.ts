"use client";
// 程序化纹理（Canvas 生成，不依赖外部图片）：木地板、瓷砖、木纹、羊毛地毯。
// UV 单位为米：ShapeGeometry 的 UV 直接取形状坐标，所以 1 个纹理周期 = 1 米 × repeat 的倒数。
import * as THREE from "three";

const rendererCaches = new WeakMap<THREE.WebGLRenderer, Map<string, THREE.Texture>>();
const fallbackCache = new Map<string, THREE.Texture>();

function storeFor(gl?: THREE.WebGLRenderer): Map<string, THREE.Texture> {
  if (!gl) return fallbackCache;
  let m = rendererCaches.get(gl);
  if (!m) {
    m = new Map();
    rendererCaches.set(gl, m);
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

function finish(canvas: HTMLCanvasElement, key: string, repeat: number, srgb = true, gl?: THREE.WebGLRenderer) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  storeFor(gl).set(key, t);
  return t;
}

/** 橡木地板：一个纹理周期 1.2m，宽 15cm 的板条错缝排列 */
export function woodFloor(base = "#c9a27a", gl?: THREE.WebGLRenderer): THREE.Texture {
  const cache = storeFor(gl);
  const key = `floor-${base}`;
  if (cache.has(key)) return cache.get(key)!;
  const S = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const r = rng(7);
  const rows = 8; // 1.2m / 8 = 15cm
  const h = S / rows;
  for (let i = 0; i < rows; i++) {
    let x = -r() * S * 0.6;
    while (x < S) {
      const len = S * (0.45 + r() * 0.5);
      g.fillStyle = shadeHex(base, (r() - 0.5) * 0.08);
      g.fillRect(x, i * h, len, h);
      // 木纹
      g.globalAlpha = 0.12;
      for (let k = 0; k < 14; k++) {
        g.strokeStyle = shadeHex(base, -0.12 - r() * 0.08);
        g.lineWidth = 1 + r() * 1.5;
        g.beginPath();
        const y = i * h + r() * h;
        g.moveTo(x, y);
        g.bezierCurveTo(x + len * 0.3, y + (r() - 0.5) * 8, x + len * 0.6, y + (r() - 0.5) * 8, x + len, y + (r() - 0.5) * 6);
        g.stroke();
      }
      g.globalAlpha = 1;
      // 拼缝
      g.fillStyle = shadeHex(base, -0.22);
      g.fillRect(x, i * h, 2, h);
      x += len;
    }
    g.fillStyle = shadeHex(base, -0.2);
    g.fillRect(0, i * h, S, 2);
  }
  return finish(c, key, 1 / 1.2, true, gl);
}

/** 瓷砖：60cm 方砖，浅色勾缝 */
export function tiles(base = "#e9e6e0", size = 0.6, gl?: THREE.WebGLRenderer): THREE.Texture {
  const cache = storeFor(gl);
  const key = `tile-${base}-${size}`;
  if (cache.has(key)) return cache.get(key)!;
  const S = 512;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const r = rng(3);
  const n = 2;
  const t = S / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      g.fillStyle = shadeHex(base, (r() - 0.5) * 0.03);
      g.fillRect(i * t, j * t, t, t);
      // 细微石纹
      g.globalAlpha = 0.08;
      for (let k = 0; k < 6; k++) {
        g.strokeStyle = shadeHex(base, -0.25);
        g.beginPath();
        g.moveTo(i * t + r() * t, j * t + r() * t);
        g.lineTo(i * t + r() * t, j * t + r() * t);
        g.stroke();
      }
      g.globalAlpha = 1;
    }
  g.fillStyle = shadeHex(base, -0.12);
  for (let i = 0; i <= n; i++) {
    g.fillRect(i * t - 2, 0, 4, S);
    g.fillRect(0, i * t - 2, S, 4);
  }
  return finish(c, key, 1 / (size * n), true, gl);
}

/** 家具用木纹（贴在 0~1 UV 的盒子面上） */
export function woodGrain(base: string, gl?: THREE.WebGLRenderer): THREE.Texture {
  const cache = storeFor(gl);
  const key = `grain-${base}`;
  if (cache.has(key)) return cache.get(key)!;
  const S = 512;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const r = rng(11);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  for (let k = 0; k < 60; k++) {
    g.globalAlpha = 0.05 + r() * 0.08;
    g.strokeStyle = shadeHex(base, -0.15 - r() * 0.1);
    g.lineWidth = 1 + r() * 3;
    g.beginPath();
    const y = r() * S;
    g.moveTo(0, y);
    g.bezierCurveTo(S * 0.3, y + (r() - 0.5) * 30, S * 0.7, y + (r() - 0.5) * 30, S, y + (r() - 0.5) * 20);
    g.stroke();
  }
  g.globalAlpha = 1;
  return finish(c, key, 1, true, gl);
}

/** 羊毛 / 织物：细噪点，让布面不那么塑料 */
export function fabric(base: string, coarse = false, gl?: THREE.WebGLRenderer): THREE.Texture {
  const cache = storeFor(gl);
  const key = `fabric-${base}-${coarse}`;
  if (cache.has(key)) return cache.get(key)!;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S);
  const r = rng(5);
  const amp = coarse ? 26 : 14;
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * amp + ((i / 4) % 2 === 0 ? 3 : -3);
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return finish(c, key, coarse ? 3 : 2, true, gl);
}

export function stripePaper(base: string, repeat: number, gl?: THREE.WebGLRenderer): THREE.Texture {
  const cache = storeFor(gl);
  const key = `wall-stripe-${base}-${repeat}`;
  if (cache.has(key)) return cache.get(key)!;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = shadeHex(base, -0.055);
  ctx.fillRect(7, 0, 21, 64);
  ctx.fillStyle = shadeHex(base, 0.028);
  ctx.fillRect(30, 0, 3, 64);
  return finish(canvas, key, repeat, true, gl);
}
