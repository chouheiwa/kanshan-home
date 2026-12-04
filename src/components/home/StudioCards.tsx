"use client";

// 工作台里的几张小卡片：如视 VR 链接、方案对比（省钱版 / 品质版 / 按预算配）、送货入屋尺寸。从 Studio.tsx 拆出。
import { useEffect, useRef, useState } from "react";
import { T } from "./i18n";
import { DEFAULT_ACCESS, type Access, type Design, type Lang, type Units } from "@/lib/home/types";
import { advisoriesForMarket } from "@/lib/home/advisory";
import { isDomesticMarket } from "@/lib/home/markets";
import { inputOf, inputRange, inputUnit, metresFrom } from "@/lib/home/units";
import type { LocalAdvice } from "@/lib/home/variants";
import type { FlowState as State } from "./Flow";

function realseeUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const allowed = /(^|\.)realsee\.(cn|com|ai)$/.test(url.hostname);
    if (allowed && url.protocol === "https:" && !url.username && !url.password && !url.port) return url.href;
  } catch {}
  return null;
}

export function HomeVr({ designId, t, locked = false }: { designId: string; t: (key: keyof typeof T) => string; locked?: boolean }) {
  const key = `kanshan-home-vr:${designId}`;
  const [url, setUrl] = useState(() => {
    try {
      return realseeUrl(localStorage.getItem(key) ?? "");
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<"vrInvalid" | "vrSaveFailed" | null>(null);
  const editor = useRef<HTMLDetailsElement>(null);

  function save(link: string | null) {
    try {
      if (link) localStorage.setItem(key, link);
      else localStorage.removeItem(key);
      setUrl(link);
      setError(null);
      if (editor.current) editor.current.open = false;
    } catch {
      setError("vrSaveFailed");
    }
  }

  return (
    <div className="home-vr">
      {url && <a className="link" href={url} target="_blank" rel="noreferrer">{t("vrOpen")} ↗</a>}
      <details ref={editor}>
        <summary>{t(url ? "vrEdit" : "vrAdd")}</summary>
        <form
          className="home-vr-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (locked) return;
            const form = event.currentTarget;
            const input = String(new FormData(form).get("vr")).trim();
            const link = realseeUrl(input);
            if (!link) {
              setError("vrInvalid");
              return;
            }
            save(link);
          }}
        >
          <label htmlFor="home-vr-url">{t("vrShareLink")}</label>
          <input key={url ?? ""} id="home-vr-url" name="vr" type="url" defaultValue={url ?? ""} placeholder="https://realsee.cn/…" required maxLength={2048} disabled={locked} />
          <div className="home-vr-actions">
            <button className="btn small-btn primary" disabled={locked}>{t("vrSave")}</button>
            {url && <button className="btn small-btn" type="button" disabled={locked} onClick={() => save(null)}>{t("vrRemove")}</button>}
          </div>
          {error && <div className="error" role="alert">{t(error)}</div>}
        </form>
      </details>
    </div>
  );
}

type VariantInfo = { mode: "save" | "premium"; totalLocal: number; currency: string; swaps: { uid: string }[] };

/** 省钱版 / 当前 / 品质版 三栏对比，一键采用（支持按房间范围过滤） */
export function ComparePlans(props: {
  designId: string;
  version: string;
  rooms?: string[];
  roomNames?: string[];
  t: (k: keyof typeof T) => string;
  lang: Lang;
  currency: string;
  locked?: boolean;
  guestLocked?: boolean;
  demoLocked?: boolean;
  onBlockedAction?: (actionLabel: string) => void;
  onApply: (s: State) => void;
}) {
  const { t, rooms, roomNames, locked = false, guestLocked = false, demoLocked = false, onBlockedAction } = props;
  const softBlocked = (guestLocked || demoLocked) && Boolean(onBlockedAction);
  const hardLocked = locked && !softBlocked;
  const roomsKey = rooms?.length ? rooms.join(",") : "";
  const [data, setData] = useState<{ current: number; variants: VariantInfo[]; localAdvice?: LocalAdvice[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState("");
  const [fit, setFit] = useState<(VariantInfo & { reached: boolean; target: number }) | null>(null);
  useEffect(() => setFit(null), [props.version, roomsKey]);
  useEffect(() => {
    const ctrl = new AbortController();
    const qs = roomsKey ? `?rooms=${encodeURIComponent(roomsKey)}` : "";
    fetch(`/api/designs/${props.designId}/variants${qs}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => !ctrl.signal.aborted && j && setData(j))
      .catch(() => {});
    return () => ctrl.abort();
  }, [props.designId, props.version, roomsKey]);
  if (!data) return null;
  const save = data.variants.find((v) => v.mode === "save");
  const prem = data.variants.find((v) => v.mode === "premium");
  const cur = save?.currency ?? "";
  const applyVariant = async (payload: { mode: "save" | "premium" | "fit"; target?: number }, label?: string) => {
    if (softBlocked) {
      onBlockedAction?.(label ?? t("apply"));
      return;
    }
    if (hardLocked) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/designs/${props.designId}/variants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, ...(rooms?.length ? { rooms } : {}) }),
      });
      if (r.ok) props.onApply(await r.json());
    } finally {
      setBusy(false);
    }
  };
  const col = (label: string, total: number, v?: VariantInfo) => (
    <div className={`plan-col ${v ? "" : "on"}`}>
      <span className="muted tiny">{label}</span>
      <b>
        {cur} {Math.round(total).toLocaleString()}
      </b>
      {v ? (
        v.swaps.length ? (
          <>
            <span className="muted tiny">
              {v.swaps.length} {t("swapsN")}
            </span>
            <button
              type="button"
              className="btn-pill ghost small"
              data-testid={`compare-apply-${v.mode}`}
              disabled={hardLocked || busy}
              onClick={() => void applyVariant({ mode: v.mode }, `${label} · ${t("apply")}`)}
            >
              {guestLocked ? `🔒 ${t("apply")}` : t("apply")}
            </button>
          </>
        ) : (
          <span className="muted tiny">—</span>
        )
      ) : null}
    </div>
  );
  return (
    <div className="soft-card">
      <div className="row-between">
        <h3 className="serif">{t("compare")}</h3>
        {roomNames && roomNames.length > 0 && (
          <span className="chip plain">{t("scopeOnly")} · {roomNames.join(props.lang === "en" ? ", " : "、")}</span>
        )}
      </div>
      <div className="plans">
        {col(t("planSave"), save?.totalLocal ?? data.current, save)}
        {col(t("planCurrent"), data.current)}
        {col(t("planPremium"), prem?.totalLocal ?? data.current, prem)}
      </div>
      <form className="fit-row" onSubmit={async (e) => {
        e.preventDefault();
        if (softBlocked) {
          onBlockedAction?.(t("fitBudget"));
          return;
        }
        if (hardLocked) return;
        const n = Number(target);
        if (!(n > 0)) return;
        setBusy(true);
        const qs = new URLSearchParams({ target: String(n) });
        if (roomsKey) qs.set("rooms", roomsKey);
        const j = await fetch(`/api/designs/${props.designId}/variants?${qs}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        setFit(j?.fit ?? null);
        setBusy(false);
      }}>
        <span className="muted small">{t("fitBudget")}</span>
        <input type="number" min={1} inputMode="decimal" value={target} disabled={hardLocked} onChange={(e) => setTarget(e.target.value)} placeholder={props.currency} aria-label={t("fitBudget")} />
        <button className="btn-pill ghost small" disabled={hardLocked || busy || (!softBlocked && !(Number(target) > 0))}>
          {guestLocked ? `🔒 ${t("fitGo")}` : t("fitGo")}
        </button>
      </form>
      {fit && (
        <div className="fit-result small">
          <b>{props.currency} {Math.round(fit.totalLocal).toLocaleString("en")}</b> · {fit.swaps.length} {t("swapsN")}
          {!fit.reached && <p className="muted tiny">{t("notReached")}</p>}
          {fit.swaps.length > 0 && (
            <button type="button" className="btn-pill primary small" disabled={hardLocked || busy} onClick={() => void applyVariant({ mode: "fit", target: fit.target }, t("fitBudget"))}>{t("apply")}</button>
          )}
        </div>
      )}
      {data.localAdvice && data.localAdvice.length > 0 && (
        <details>
          <summary className="small">{t("localVsImport")}</summary>
          <ul className="local-advice">
            {data.localAdvice.map((a) => (
              <li key={a.itemId}>
                <span className={`chip ${a.verdict === "local" ? "warn" : "ok"}`}>{t(a.verdict === "local" ? "localBetter" : "importBetter")}</span>
                <span>{a.name[props.lang]} — {a.reason[props.lang]}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** 入户门 / 电梯尺寸：大件能不能送进屋（跟随尺寸单位） */
export function AccessCard({ design, t, units, locked = false, onChange }: { design: Design; t: (k: keyof typeof T) => string; units: Units; locked?: boolean; onChange: (a: Partial<Access>) => void }) {
  const a = { ...DEFAULT_ACCESS, ...design.access };
  const range = inputRange(units);
  const field = (k: "doorW" | "liftDoorW" | "liftDepth", label: string) => (
    <label className="access-field">
      <span className="muted small">{label}</span>
      <span>
        <input
          type="number"
          min={range.min}
          max={range.max}
          step={range.step}
          disabled={locked}
          defaultValue={inputOf(a[k], units)}
          key={`${design.id}-${k}-${a[k]}-${units}`}
          onBlur={(e) => {
            if (locked) return;
            const v = Math.round(metresFrom(Number(e.target.value), units) * 100) / 100;
            if (v && Math.abs(v - a[k]) > 0.005) onChange({ [k]: v });
          }}
        />{" "}
        {inputUnit(units)}
      </span>
    </label>
  );
  return (
    <div className="soft-card">
      <h3 className="serif">{t("access")}</h3>
      {field("doorW", t("doorW"))}
      {field("liftDoorW", t("liftDoorW"))}
      {field("liftDepth", t("liftDepth"))}
      <p className="muted tiny">{t("accessNote")}</p>
    </div>
  );
}

/** 品类级「本地做 vs 佛山直采/跨境运」建议 */
export function AdvisoryCard({ lang, t, market }: { lang: Lang; t: (k: keyof typeof T) => string; market?: string }) {
  const cn = isDomesticMarket(market);
  const items = advisoriesForMarket(market);
  const verdictLabel = { local: t("verdictLocal"), import: t(cn ? "verdictImportCn" : "verdictImport"), either: t("verdictEither") } as const;
  const verdictTone = { local: "warn", import: "ok", either: "" } as const;
  return (
    <details className="soft-card">
      <summary><h3 className="serif">{t(cn ? "advisoryCn" : "advisory")}</h3></summary>
      <p className="muted tiny">{t(cn ? "advisoryHintCn" : "advisoryHint")}</p>
      <ul className="advisory-list">
        {items.map((a) => (
          <li key={a.id}>
            <span className={`chip ${verdictTone[a.verdict]}`}>{verdictLabel[a.verdict]}</span>
            <b>{a.name[lang]}</b>
            <p className="muted">{a.why[lang]}</p>
            <p>{a.tip[lang]}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}
