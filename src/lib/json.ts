import fs from "node:fs/promises";
import path from "node:path";
import { jsonrepair } from "jsonrepair";

/** 从模型输出里抠出 JSON（容忍代码块、前后废话、漏逗号） */
export function extractJson(raw: string): unknown {
  let s = raw.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1];
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start < 0 || end < 0) throw new Error("模型没有返回 JSON");
  const body = s.slice(start, end + 1);
  try {
    return JSON.parse(body);
  } catch {
    return JSON.parse(jsonrepair(body));
  }
}

/** 解析失败时保存模型原始输出，方便排查 */
export async function dumpRaw(tag: string, raw: string) {
  const dir = path.join(process.cwd(), "data/_debug");
  await fs.mkdir(dir, { recursive: true }).catch(() => {});
  await fs.writeFile(path.join(dir, `${tag}-${Date.now()}.txt`), raw).catch(() => {});
}
