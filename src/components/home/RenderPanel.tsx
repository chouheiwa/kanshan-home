"use client";

// 后端效果图面板：提交任务 → 轮询状态 → 显示服务器渲染好的 PNG。从 Studio.tsx 拆出。
import { useCallback, useEffect, useRef, useState } from "react";
import { T } from "./i18n";
import type { Floorplan, Lang } from "@/lib/home/types";

type RenderJob = { id: string; status: "queued" | "running" | "done" | "error"; startedAt?: number; etaSec: number; queue?: number; now?: number; error?: string };

/** 后端效果图：提交任务 → 轮询状态 → 显示服务器渲染好的 PNG */
export function RenderPanel(props: { designId: string; version: string; fp: Floorplan; roomId: string; setRoomId: (id: string) => void; lang: Lang; t: (k: keyof typeof T) => string; panorama: boolean; onClose: () => void }) {
  const { designId, fp, roomId, t, panorama } = props;
  const [quality, setQuality] = useState<"preview" | "final">("preview");
  const [job, setJob] = useState<RenderJob | null>(null);
  const [err, setErr] = useState("");
  const [, tick] = useState(0);
  const requestNumber = useRef(0);

  const submit = useCallback(async () => {
    const current = ++requestNumber.current;
    setErr("");
    setJob(null);
    try {
      const r = await fetch(`/api/designs/${designId}/renders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId, quality: panorama ? "panorama" : quality }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      if (requestNumber.current === current) setJob({ ...j, now: Date.now() });
    } catch (e) {
      if (requestNumber.current === current) setErr((e as Error).message);
    }
  }, [designId, roomId, quality, panorama]);

  // 换房间 / 换档位 / 设计有变化时自动提交（同一场景服务端会直接返回缓存）
  useEffect(() => {
    submit();
  }, [submit, props.version]);

  useEffect(() => {
    if (!job || job.status === "done" || job.status === "error") return;
    let active = true;
    const timer = setInterval(async () => {
      tick((n) => n + 1);
      try {
        const res = await fetch(`/api/renders/${job.id}`);
        if (!res.ok) return;
        const next: RenderJob = await res.json();
        if (active && (next.status !== job.status || next.queue !== job.queue)) setJob(next);
      } catch {
        // Transient polling failures are retried on the next tick.
      }
    }, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [job]);

  const elapsed = job?.startedAt ? (Date.now() - job.startedAt) / 1000 : 0;
  const pct = job?.status === "running" ? Math.min(95, Math.round((elapsed / Math.max(job.etaSec, 1)) * 100)) : 0;
  const img = job?.status === "done" ? `/api/renders/${job.id}/image` : null;

  return (
    <div className="render-panel">
      <div className="render-view">
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={img} alt="render" />
        ) : (
          <div className="render-wait">
            {err ? (
              <span className="render-err">
                {t("renderFail")}: {err}
              </span>
            ) : job?.status === "error" ? (
              <span className="render-err">
                {t("renderFail")}: <code>{job.error}</code>
              </span>
            ) : (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/kanshan/sway.gif" width={56} height={56} alt="" />
                <span>
                  {job?.status === "running" ? `${t("rendering")} ${pct}% · ${Math.round(elapsed)}s` : `${t("queued")}${job?.queue && job.queue > 0 ? ` #${job.queue}` : ""}`}
                </span>
                <div className="render-progress">
                  <i style={{ width: `${pct}%` }} />
                </div>
                <span className="muted tiny">{t("renderHint")}</span>
              </>
            )}
          </div>
        )}
      </div>
      <div className="photo-bar">
        <div className="photo-rooms">
          {fp.rooms.map((r) => (
              <button key={r.id} className={r.id === roomId ? "on" : ""} onClick={() => props.setRoomId(r.id)}>
                {r.name[props.lang]}
              </button>
            ))}
        </div>
        {!panorama && <div className="photo-rooms">
          {(["preview", "final"] as const).map((q) => (
            <button key={q} className={q === quality ? "on" : ""} onClick={() => setQuality(q)}>
              {q === "preview" ? t("qPreview") : t("qFinal")}
            </button>
          ))}
        </div>}
        <span className="photo-progress">{img ? t("rendered") : ""}</span>
        {img && (
          <a className="btn small-btn" href={img} download={`kanshan-${roomId}-${panorama ? "360" : quality}.png`}>
            {t("download")}
          </a>
        )}
        {(job?.status === "error" || err) && (
          <button className="btn small-btn" onClick={submit}>
            {t("renderAgain")}
          </button>
        )}
        <button className="btn small-btn" onClick={props.onClose}>
          {t("exitPhoto")}
        </button>
      </div>
    </div>
  );
}
