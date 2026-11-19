// 繁体文案自动生成：新写文案时，繁体一栏写 "@auto"，跑这个脚本就按简体用 OpenCC 转成繁体（香港字形）并写回源文件。
//   npx tsx scripts/fill-hant.ts          生成并写回
//   npx tsx scripts/fill-hant.ts --check  只检查，还有 "@auto" 没生成就退出码 1（单元测试里也会检查）
// 支持两种写法（同一行内）：
//   { ..., "zh-Hans": "简体", "zh-Hant": "@auto", ... }
//   tr("English", "简体", "@auto", "日本語")
// 注意：自动转出来的是繁体书面语，不是粤语口语。已有的人工粤语文案不会被改动。
import fs from "node:fs";
import path from "node:path";
import * as OpenCC from "opencc-js";

const toHant = (() => {
  const convert = OpenCC.Converter({ from: "cn", to: "hk" });
  const fix: Record<string, string> = { 户: "戶" }; // opencc 的 hk 方案没把「户」转成香港通用的「戶」
  return (s: string) => convert(s).replace(/[户]/g, (c) => fix[c] ?? c);
})();

const LIT = String.raw`("(?:[^"\\]|\\.)*"|\x60(?:[^\x60\\]|\\.)*\x60)`;
const OBJ = new RegExp(String.raw`("zh-Hans"\s*:\s*)` + LIT + String.raw`(\s*,\s*"zh-Hant"\s*:\s*)"@auto"`, "g");
const TR = new RegExp(String.raw`(\btr\(\s*)` + LIT + String.raw`(\s*,\s*)` + LIT + String.raw`(\s*,\s*)"@auto"`, "g");

/** 把一个字符串字面量（含引号）里的简体转成繁体；只动汉字，模板里的 ${...} 是 ASCII，不受影响 */
const convertLiteral = (lit: string) => lit[0] + toHant(lit.slice(1, -1)) + lit[lit.length - 1];

export function fillHant(source: string): { out: string; count: number } {
  let count = 0;
  let out = source.replace(OBJ, (_m, pre: string, hans: string, mid: string) => {
    count++;
    return `${pre}${hans}${mid}${convertLiteral(hans)}`;
  });
  out = out.replace(TR, (_m, pre: string, en: string, c1: string, hans: string, c2: string) => {
    count++;
    return `${pre}${en}${c1}${hans}${c2}${convertLiteral(hans)}`;
  });
  return { out, count };
}

export function sourceFiles(dir = path.join(process.cwd(), "src")): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? sourceFiles(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}

function main() {
  const check = process.argv.includes("--check");
  let total = 0;
  const left: string[] = [];
  for (const file of sourceFiles()) {
    const src = fs.readFileSync(file, "utf8");
    if (!src.includes('"@auto"')) continue;
    const { out, count } = fillHant(src);
    if (out.includes('"@auto"')) left.push(path.relative(process.cwd(), file));
    if (check || !count) continue;
    fs.writeFileSync(file, out);
    total += count;
    console.log(`${path.relative(process.cwd(), file)}：生成 ${count} 条繁体`);
  }
  if (left.length) console.error(`还有 "@auto" 没能生成（格式不支持，请手写繁体）：${left.join("、")}`);
  if (check) {
    const pending = sourceFiles().filter((f) => fs.readFileSync(f, "utf8").includes('"@auto"'));
    if (pending.length) {
      console.error(`有 ${pending.length} 个文件还有 "@auto"，先运行 npx tsx scripts/fill-hant.ts`);
      process.exit(1);
    }
    console.log("繁体文案都已生成。");
    return;
  }
  console.log(`共生成 ${total} 条。`);
}

if (process.argv[1]?.endsWith("fill-hant.ts")) main();
