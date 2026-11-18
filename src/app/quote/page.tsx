"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { ReviewEvent } from "@/lib/types";

type Meta = { id: string; title: string; summary: string; risks: number; demo: boolean };

export default function Home() {
  const router = useRouter();
  const [reviews, setReviews] = useState<Meta[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>("");
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"photo" | "text">("photo");
  const [steps, setSteps] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/reviews")
      .then((r) => r.json())
      .then((b) => setReviews(b.reviews ?? []));
  }, []);

  function choose(f: File | null) {
    setFile(f);
    setError("");
    if (preview) URL.revokeObjectURL(preview);
    setPreview(f ? URL.createObjectURL(f) : "");
  }

  async function useSample() {
    const blob = await (await fetch("/samples/quote-sz-89.png")).blob();
    setMode("photo");
    choose(new File([blob], "quote-sz-89.png", { type: "image/png" }));
  }

  async function run() {
    if (busy) return;
    const form = new FormData();
    if (mode === "photo") {
      if (!file) return setError("請先揀一張報價單相片");
      form.append("file", file);
    } else {
      if (text.trim().length < 20) return setError("報價單文字太少");
      form.append("text", text);
    }
    setBusy(true);
    setError("");
    setSteps([]);
    try {
      const res = await fetch("/api/reviews", { method: "POST", body: form });
      if (!res.ok || !res.body) throw new Error((await res.json()).error ?? `HTTP ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() ?? "";
        for (const part of parts) {
          const line = part.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const e = JSON.parse(line.slice(6)) as ReviewEvent;
          if (e.type === "step") setSteps((s) => [...s, e.message]);
          if (e.type === "error") throw new Error(e.message);
          if (e.type === "done") return router.push(`/r/${e.id}`);
        }
      }
      throw new Error("連線中斷");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="home">
      <section className="hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={busy ? "/kanshan/sway.gif" : "/kanshan/wave.gif"} width={150} height={150} alt="刘看山" className="hero-kanshan" />
        <h1>北上裝修通</h1>
        <p className="tagline">
          喺深圳、珠海、中山買咗樓要裝修？影低內地裝修公司嘅報價單，看山師傅幫你逐項用廣東話講清楚、標出啲坑，每個坑都有知乎過來人嘅真實經歷，仲幫你寫埋用普通話問師傅嘅說話。
        </p>
      </section>

      <section className="panel upload">
        <div className="seg">
          <button className={mode === "photo" ? "on" : ""} onClick={() => setMode("photo")}>
            影相上傳
          </button>
          <button className={mode === "text" ? "on" : ""} onClick={() => setMode("text")}>
            貼文字
          </button>
        </div>

        {mode === "photo" ? (
          <div
            className={`drop ${preview ? "has" : ""}`}
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              choose(e.dataTransfer.files?.[0] ?? null);
            }}
          >
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="報價單預覽" />
            ) : (
              <div className="drop-hint">
                <b>拖入或點擊選擇報價單相片</b>
                <span>PNG / JPG / HEIC。相片只喺本機識別文字，只有識別出嘅文字會交俾知乎直答分析</span>
              </div>
            )}
            <input ref={input} type="file" accept="image/*" hidden onChange={(e) => choose(e.target.files?.[0] ?? null)} />
          </div>
        ) : (
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} placeholder="將報價單內容貼喺度（每行一項）" />
        )}

        <div className="upload-actions">
          <button className="btn primary" onClick={run} disabled={busy}>
            {busy ? "看山師傅睇緊…" : "幫我睇單"}
          </button>
          <button className="link" onClick={useSample} disabled={busy}>
            冇報價單？用示例試吓
          </button>
        </div>

        {busy && (
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={i} className={i === steps.length - 1 ? "now" : ""}>
                {s}
              </li>
            ))}
          </ol>
        )}
        {error && <p className="error">出錯：{error}</p>}
      </section>

      {reviews.length > 0 && (
        <section className="panel">
          <h3>睇過嘅報價單</h3>
          <div className="cards">
            {reviews.map((r) => (
              <Link key={r.id} href={`/r/${r.id}`} className="card">
                {r.demo && <span className="badge">示例</span>}
                <b>{r.title}</b>
                <span className="muted small">{r.summary}</span>
                <span className="small risk-count">{r.risks} 個風險點</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <footer className="foot muted small">
        內容來自知乎開放平台（知乎搜索、知乎直答）· 文字識別：macOS 本機 Vision · 刘看山官方 IP 素材 · 本工具只提供參考，唔構成法律或工程意見
      </footer>
    </main>
  );
}
