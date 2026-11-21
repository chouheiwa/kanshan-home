// 刘看山官方 IP 素材（public/kanshan/*.gif，320×320）→ 体积更小的动图 WebP 和静态 PNG（首帧）。
// 小图（160）给头像用，大图（240）给欢迎区、空状态用；静态图在系统开启「减少动态效果」时显示。
// 运行：npx tsx scripts/kanshan-assets.ts
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const dir = path.join(process.cwd(), "public/kanshan");
async function main() {
  for (const mood of ["idle", "sway", "wave"]) {
    const src = path.join(dir, `${mood}.gif`);
    for (const size of [160, 240]) {
      await sharp(src, { animated: true }).resize(size, size).webp({ quality: 70, alphaQuality: 80, effort: 6 }).toFile(path.join(dir, `${mood}-${size}.webp`));
      await sharp(src, { page: 0 }).resize(size, size).png({ compressionLevel: 9, palette: true }).toFile(path.join(dir, `${mood}-${size}.png`));
    }
  }
  for (const f of fs.readdirSync(dir).sort()) console.log(f.padEnd(16), `${Math.round(fs.statSync(path.join(dir, f)).size / 1024)} KB`);
}
void main();
