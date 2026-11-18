// 用一張報價單圖片生成隨倉庫提交的示例：npx tsx scripts/make-demo.ts <圖片> <demo-id>
import fs from "node:fs";
import path from "node:path";
import { reviewQuote } from "../src/lib/review";

async function main() {
  const [img, id] = process.argv.slice(2);
  const dir = path.join(process.cwd(), "data/demo", id);
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(img).slice(1).toLowerCase().replace("jpeg", "jpg");
  const image = `quote.${ext}`;
  fs.copyFileSync(img, path.join(dir, image));
  const r = await reviewQuote({ imagePath: path.join(dir, image) }, (m) => console.log("·", m));
  fs.writeFileSync(path.join(dir, "review.json"), JSON.stringify({ id, createdAt: Date.now(), image, ...r }, null, 2));
  console.log("done", dir);
}
main().catch((e) => (console.error(e), process.exit(1)));
