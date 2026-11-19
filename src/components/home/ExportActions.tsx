"use client";

import { useState } from "react";

export function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="btn small-btn no-print"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setOk(true);
          setTimeout(() => setOk(false), 1500);
        } catch {}
      }}
    >
      {ok ? done : label}
    </button>
  );
}

export function PrintButton({ label }: { label: string }) {
  return (
    <button className="btn small-btn primary no-print" onClick={() => window.print()}>
      {label}
    </button>
  );
}

/** 复制分享链接：业主页传入只读链接（/s/<token>），不要直接复制地址栏（里面是方案 id） */
export function ShareButton({ url, label, done }: { url?: string; label: string; done: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="btn small-btn no-print"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url ?? location.href);
          setOk(true);
          setTimeout(() => setOk(false), 1500);
        } catch {}
      }}
    >
      {ok ? done : label}
    </button>
  );
}
