"use client";

// 统一的轻弹窗（替代浏览器原生 prompt / confirm），支持键盘 Enter / Esc 和四语文案。
import { useCallback, useEffect, useRef, useState } from "react";
import type { T } from "./i18n";

type DialogReq =
  | { kind: "confirm"; message: string; danger?: boolean; resolve: (ok: boolean) => void }
  | { kind: "prompt"; message: string; initial: string; maxLength?: number; resolve: (value: string | null) => void };

export function useActionDialog(t: (k: keyof typeof T) => string) {
  const [req, setReq] = useState<DialogReq | null>(null);
  const [val, setVal] = useState("");
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (req && !el.open) el.showModal();
    if (!req && el.open) el.close();
  }, [req]);

  const confirm = useCallback((message: string, opts: { danger?: boolean } = {}) => {
    return new Promise<boolean>((resolve) => {
      setReq({ kind: "confirm", message, danger: opts.danger, resolve });
    });
  }, []);

  const prompt = useCallback((message: string, initial = "", maxLength = 60) => {
    return new Promise<string | null>((resolve) => {
      setVal(initial);
      setReq({ kind: "prompt", message, initial, maxLength, resolve });
    });
  }, []);

  const close = useCallback((accepted: boolean) => {
    setReq((cur) => {
      if (!cur) return null;
      if (cur.kind === "confirm") cur.resolve(accepted);
      else cur.resolve(accepted ? val : null);
      return null;
    });
  }, [val]);

  const dialog = (
    <dialog
      ref={ref}
      className="plan-dialog action-dialog"
      onCancel={(e) => {
        e.preventDefault();
        close(false);
      }}
      onClick={(e) => {
        if (e.target === ref.current) close(false);
      }}
    >
      {req && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            close(true);
          }}
        >
          <p className="action-dialog-msg">{req.message}</p>
          {req.kind === "prompt" && (
            <input
              type="text"
              className="action-dialog-input"
              value={val}
              maxLength={req.maxLength ?? 60}
              autoFocus
              onChange={(e) => setVal(e.target.value)}
            />
          )}
          <div className="action-dialog-bar">
            <button type="button" className="btn-pill ghost small" onClick={() => close(false)}>
              {t("cancel")}
            </button>
            <button
              type="submit"
              className={`btn-pill small ${req.kind === "confirm" && req.danger ? "danger-btn" : "primary"}`}
              autoFocus={req.kind === "confirm"}
            >
              {req.kind === "prompt" ? t("save") : t("confirm")}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );

  return { confirm, prompt, dialog };
}
