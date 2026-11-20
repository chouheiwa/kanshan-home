// 知乎原话的英文 / 日文译文：懒加载、按原文哈希缓存 7 天。逐字核对仍对中文原文，译文只作阅读辅助。
import crypto from "node:crypto";
import { cacheGet, cacheSet } from "./db";
import { chat } from "./agent/llm";

export type GlossLang = "en" | "ja";
export type Translator = (text: string, lang: GlossLang) => Promise<string>;

const defaultTranslator: Translator = async (text, lang) => {
  const res = await chat([{
    role: "user",
    content: `Translate this Chinese furniture-shopping advice into ${lang === "en" ? "English" : "Japanese"}. One or two plain sentences, faithful to the original, no commentary. Reply with the translation only.\n<text>\n${text.slice(0, 500)}\n</text>`,
  }], []);
  return (res.content ?? "").trim().slice(0, 400);
};

export async function glossQuote(text: string, lang: GlossLang, translate: Translator = defaultTranslator): Promise<string> {
  const clean = text.trim().slice(0, 500);
  if (!clean) return "";
  const key = `gloss:${lang}:${crypto.createHash("sha1").update(clean).digest("hex")}`;
  const hit = cacheGet<string>(key);
  if (hit !== undefined) return hit;
  const out = await translate(clean, lang);
  if (out) cacheSet(key, out, 7 * 86_400_000);
  return out;
}