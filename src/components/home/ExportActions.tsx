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

export function ShareButton({ label, done }: { label: string; done: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="btn small-btn no-print"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(location.href);
          setOk(true);
          setTimeout(() => setOk(false), 1500);
        } catch {}
      }}
    >
      {ok ? done : label}
    </button>
  );
}
