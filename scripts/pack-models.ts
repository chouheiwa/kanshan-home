/**
 * 将 public/models/<id>/model.gltf + .bin + textures/*.jpg 打包并压缩为单文件标准 GLB 2.0（model.glb）：
 * - 漫反射贴图（_diff）：最大 768px，mozjpeg quality 82
 * - 法线 / 粗糙度 / AO 贴图（_nor_ / _arm_ / _rough_）：最大 512px，mozjpeg quality 80
 * - 标准 glTF 2.0 内嵌 JPEG，Three.js GLTFLoader 与 Blender import_scene.gltf 均 100% 原生兼容
 *
 * 用法：
 *   npx tsx scripts/pack-models.ts           # 生成 model.glb，保留原文件用于对比
 *   npx tsx scripts/pack-models.ts --clean   # 生成 model.glb 并删除已打包的 .gltf/.bin/textures
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.join(process.cwd(), "public/models");
const CLEAN = process.argv.includes("--clean");

function pad4(buf: Buffer, fillByte: number): Buffer {
  const rem = buf.length % 4;
  if (rem === 0) return buf;
  return Buffer.concat([buf, Buffer.alloc(4 - rem, fillByte)]);
}

async function optimizeImage(filePath: string, uri: string): Promise<Buffer> {
  const lower = uri.toLowerCase();
  const isUtilityMap = lower.includes("_arm") || lower.includes("_rough") || lower.includes("_nor");
  const maxDim = isUtilityMap ? 512 : 768;
  const quality = isUtilityMap ? 80 : 82;
  return sharp(filePath)
    .resize({ width: maxDim, height: maxDim, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality, mozjpeg: true })
    .toBuffer();
}

function dirSize(dir: string): number {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    total += entry.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return total;
}

async function packOne(modelId: string) {
  const dir = path.join(ROOT, modelId);
  const gltfPath = path.join(dir, "model.gltf");
  if (!fs.existsSync(gltfPath)) return null;

  const beforeBytes = dirSize(dir);
  const gltf = JSON.parse(fs.readFileSync(gltfPath, "utf8")) as {
    buffers: { byteLength: number; uri?: string }[];
    bufferViews: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }[];
    images?: { uri?: string; mimeType?: string; bufferView?: number; name?: string }[];
  };

  if (!Array.isArray(gltf.buffers) || gltf.buffers.length !== 1 || !gltf.buffers[0].uri) {
    throw new Error(`${modelId}: expected single external buffer`);
  }

  const binPath = path.join(dir, gltf.buffers[0].uri);
  const binChunks: Buffer[] = [pad4(fs.readFileSync(binPath), 0)];
  let cursor = binChunks[0].length;

  const images = gltf.images ?? [];
  for (const img of images) {
    if (!img.uri) continue;
    const imgPath = path.join(dir, img.uri);
    const optimized = await optimizeImage(imgPath, img.uri);
    const viewIdx = gltf.bufferViews.length;
    gltf.bufferViews.push({
      buffer: 0,
      byteOffset: cursor,
      byteLength: optimized.length,
    });
    const padded = pad4(optimized, 0);
    binChunks.push(padded);
    cursor += padded.length;
    delete img.uri;
    img.bufferView = viewIdx;
    img.mimeType = "image/jpeg";
  }

  const binBody = Buffer.concat(binChunks);
  delete gltf.buffers[0].uri;
  gltf.buffers[0].byteLength = binBody.length;

  const jsonBody = pad4(Buffer.from(JSON.stringify(gltf), "utf8"), 0x20);
  const totalLength = 12 + 8 + jsonBody.length + 8 + binBody.length;

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);          // version 2
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBody.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBody.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // "BIN\0"

  const glb = Buffer.concat([header, jsonHeader, jsonBody, binHeader, binBody]);
  const outPath = path.join(dir, "model.glb");
  fs.writeFileSync(outPath, glb);

  if (CLEAN) {
    fs.rmSync(gltfPath, { force: true });
    fs.rmSync(binPath, { force: true });
    fs.rmSync(path.join(dir, "textures"), { recursive: true, force: true });
  }

  return { modelId, beforeBytes, afterBytes: glb.length, textures: images.length };
}

async function main() {
  const dirs = fs.readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  let totalBefore = 0;
  let totalAfter = 0;
  for (const id of dirs) {
    const r = await packOne(id);
    if (!r) continue;
    totalBefore += r.beforeBytes;
    totalAfter += r.afterBytes;
    const pct = Math.round((1 - r.afterBytes / r.beforeBytes) * 100);
    console.log(`${id.padEnd(28)} ${(r.beforeBytes / 1024).toFixed(0).padStart(5)} KB -> ${(r.afterBytes / 1024).toFixed(0).padStart(5)} KB  (-${pct}%, ${r.textures} textures packed)`);
  }
  const totalPct = totalBefore ? Math.round((1 - totalAfter / totalBefore) * 100) : 0;
  console.log("-".repeat(76));
  console.log(`TOTAL                        ${(totalBefore / 1024 / 1024).toFixed(2).padStart(5)} MB -> ${(totalAfter / 1024 / 1024).toFixed(2).padStart(5)} MB  (-${totalPct}%)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
