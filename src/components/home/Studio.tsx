"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { T, TOOL_LABEL, starters } from "./i18n";
import { DEFAULT_ACCESS, type Access } from "@/lib/home/types";
import { FinishControls, FloorplanImport, UtilityEditor, WallReview } from "./PlanTools";
import { explainBudget } from "@/lib/home/budgetExplain";
import type { AgentEvent, Budget, CatalogItem, ComplianceIssue, Design, Finishes, Floorplan, ImportedFloorplan, Lang, Market, ToolTrace, UtilityPoint } from "@/lib/home/types";

const Scene3D = dynamic(() => import("./Scene3D"), { ssr: false, loading: () => <div className="scene-loading">3D…</div> });

type State = { design: Design; budget: Budget; compliance: ComplianceIssue[] };
type FpSummary = { id: string; name: Record<Lang, string>; blurb: Record<Lang, string>; market?: string; area: number; bedrooms: number };
type Pending = { user: string; tools: ToolTrace[] } | null;

const LANG_LABEL: Record<Lang, string> = { en: "EN", "zh-Hant": "繁", ja: "日" };
const STORE_KEY = "kanshan-home-design";

export default function Studio() {
  const [presetFloorplan, setPresetFloorplan] = useState<Floorplan | null>(null);
  const [catalog, setCatalog] = useState<Map<string, CatalogItem>>(new Map());
  const [markets, setMarkets] = useState<Market[]>([]);
  const [st, setSt] = useState<State | null>(null);
  const [fpList, setFpList] = useState<FpSummary[]>([]);
  const [initialized, setInitialized] = useState(false);
  const [creating, setCreating] = useState(false);
  const [top, setTop] = useState(false);
  const [view, setView] = useState<"design" | "walls" | "panorama" | "utilities">("design");
  const [panoramaRoom, setPanoramaRoom] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [setupLang, setSetupLang] = useState<Lang>("en");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const stageRef = useRef<HTMLElement>(null);
  const [photoRoom, setPhotoRoom] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState("");
  const [hl, setHl] = useState<string | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null);

  const lang: Lang = st?.design.lang ?? setupLang;
  const fp = st?.design.importedFloorplan ?? presetFloorplan;
  const t = (k: keyof typeof T) => T[k][lang];
  const market = markets.find((m) => m.code === st?.design.market);

  // ---------- 初始化 ----------
  useEffect(() => {
    (async () => {
      const [list, c] = await Promise.all([fetch("/api/floorplan?list=1").then((r) => r.json()), fetch("/api/catalog").then((r) => r.json())]);
      setFpList(list);
      setCatalog(new Map((c.catalog as CatalogItem[]).map((x) => [x.id, x])));
      setMarkets(c.markets);
      let id: string | null = null;
      try {
        id = new URLSearchParams(location.search).get("d") ?? localStorage.getItem(STORE_KEY);
      } catch {}
      let s: State | null = null;
      if (id) {
        const r = await fetch(`/api/designs/${id}`);
        if (r.ok) s = await r.json();
      }
      setSt(s);
      setInitialized(true);
    })().catch((e) => setError(String(e)));
  }, []);

  // 设计用哪套户型，就加载哪套
  const fpId = st && !st.design.importedFloorplan ? st.design.floorplanId ?? "" : null;
  useEffect(() => {
    if (fpId === null) return;
    const controller = new AbortController();
    fetch(`/api/floorplan?id=${encodeURIComponent(fpId)}`, { signal: controller.signal })
      .then((r) => r.json())
      .then(setPresetFloorplan)
      .catch((e) => {
        if (!controller.signal.aborted) setError(String(e));
      });
    return () => controller.abort();
  }, [fpId]);

  async function newDesign(market: string, l: Lang, floorplanId?: string, importedFloorplan?: ImportedFloorplan) {
    setCreating(true);
    setError("");
    try {
      const res = await fetch("/api/designs", { method: "POST", body: JSON.stringify({ market, lang: l, floorplanId, importedFloorplan }) });
      if (!res.ok) throw new Error((await res.json()).error ?? `HTTP ${res.status}`);
      const d: Design = await res.json();
      const state = await fetch(`/api/designs/${d.id}`);
      if (!state.ok) throw new Error(`HTTP ${state.status}`);
      const s: State = await state.json();
      try {
        localStorage.setItem(STORE_KEY, d.id);
      } catch {}
      const url = new URL(location.href);
      if (url.searchParams.has("d")) {
        url.searchParams.set("d", d.id);
        history.replaceState(history.state, "", url);
      }
      setPhotoRoom(null);
      setView("design");
      setPanoramaRoom("");
      setSt(s);
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setCreating(false);
    }
  }

  const patch = useCallback(
    async (body: { market?: string; lang?: string; floorplanId?: string; access?: Partial<Access>; finishes?: Finishes; utilityPoints?: UtilityPoint[] }) => {
      if (!st || creating || pending || savingRef.current) return false;
      savingRef.current = true;
      setSaving(true);
      setError("");
      try {
        const res = await fetch(`/api/designs/${st.design.id}`, { method: "PATCH", body: JSON.stringify(body) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
        setSt(data);
        if (body.floorplanId) { setView("design"); setPanoramaRoom(""); }
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [st, creating, pending],
  );

  const refresh = useCallback(async (id: string) => {
    const s: State = await fetch(`/api/designs/${id}`).then((r) => r.json());
    setSt(s);
  }, []);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [st?.design.messages.length, pending]);

  // ---------- 对话 ----------
  async function send(text: string) {
    if (!st || pending || creating || savingRef.current || !text.trim()) return;
    setInput("");
    setError("");
    setPending({ user: text, tools: [] });
    try {
      const res = await fetch(`/api/designs/${st.design.id}/chat`, { method: "POST", body: JSON.stringify({ message: text }) });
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
          const e = JSON.parse(line.slice(6)) as AgentEvent;
          if (e.type === "tool") setPending((p) => (p ? { ...p, tools: [...p.tools, { name: e.name, summary: e.summary, ok: e.ok }] } : p));
          if (e.type === "design") setSt((s) => (s ? { design: e.design, budget: e.budget ?? s.budget, compliance: e.compliance ?? s.compliance } : s));
          if (e.type === "error") throw new Error(e.message);
        }
      }
      // 同一个同步块里更新设计和清掉「进行中」，避免最后一条回复闪两次
      const s: State = await fetch(`/api/designs/${st.design.id}`).then((r) => r.json());
      setSt(s);
      setPending(null);
    } catch (e) {
      setError((e as Error).message);
      setPending(null);
    }
  }

  const importDialog = importOpen && (
    <FloorplanImport lang={lang} onClose={() => setImportOpen(false)} onSave={async (plan) => {
      const success = await newDesign(st?.design.market ?? "SG", lang, undefined, plan);
      if (success) setImportOpen(false);
      return success;
    }} />
  );

  if (initialized && !st) {
    return (
      <main className="studio-start">
        <form
          className="card"
          onSubmit={(event) => {
            event.preventDefault();
            const id = new FormData(event.currentTarget).get("floorplan");
            const selected = fpList.find((f) => f.id === id);
            if (selected) void newDesign(selected.market ?? "SG", lang, selected.id);
          }}
        >
          <div className="setup-heading">
            <h1>{t("chooseHome")}</h1>
            <select aria-label="Language" value={lang} onChange={(e) => setSetupLang(e.target.value as Lang)}>
              {(["en", "zh-Hant", "ja"] as const).map((l) => <option value={l} key={l}>{LANG_LABEL[l]}</option>)}
            </select>
          </div>
          <button className="btn primary-ghost" type="button" disabled={creating} onClick={() => setImportOpen(true)}>{t("uploadPlan")}</button>
          <div className="setup-divider">{t("orPreset")}</div>
          <label htmlFor="start-floorplan">{t("home")}</label>
          <select id="start-floorplan" name="floorplan" defaultValue="" required disabled={creating}>
            <option value="" disabled>{t("chooseHome")}</option>
            {fpList.map((f) => <option key={f.id} value={f.id}>{f.name[lang]}</option>)}
          </select>
          <button className="btn primary" disabled={creating}>{t("startDesign")}</button>
          {error && <p className="error small" role="alert">{error}</p>}
        </form>
        {importDialog}
      </main>
    );
  }
  if (!fp || !st || !market || (st.design.floorplanId && fp.id !== st.design.floorplanId)) return <main className="studio-loading">{error || "Loading…"}</main>;

  const locked = !!pending || creating || saving;
  const defaultRoom = fp.rooms.find((room) => room.kind === "living") ?? fp.rooms[0];
  const activeRoom = fp.rooms.find((room) => room.id === panoramaRoom) ?? defaultRoom;
  const cur = { code: market.currency, perCny: market.perCny };
  const fmt = (cny: number) => `${market.currency} ${Math.round(cny * market.perCny).toLocaleString()}`;
  const b = st.budget;

  return (
    <main className="studio">
      {importDialog}
      <header className="studio-top">
        <div className="brand-block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/kanshan/wave.gif" width={40} height={40} alt="" />
          <div>
            <b>{t("title")}</b>
            <span className="muted small">{t("tagline")}</span>
          </div>
        </div>
        <div className="top-controls">
          <label className="small muted">{t("home")}</label>
          <select
            value={fp.id}
            disabled={locked}
            onChange={(e) => {
              if (st.design.placements.length && !confirm(t("switchFp"))) return;
              patch({ floorplanId: e.target.value });
            }}
          >
            {st.design.importedFloorplan && <option value={fp.id}>{fp.name[lang]}</option>}
            {fpList.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name[lang]}
              </option>
            ))}
          </select>
          <button className="btn small-btn" onClick={() => setImportOpen(true)} disabled={locked}>{t("uploadPlan")}</button>
          <label className="small muted">{t("shipTo")}</label>
          <select value={st.design.market} onChange={(e) => patch({ market: e.target.value })} disabled={locked}>
            {markets.map((m) => (
              <option key={m.code} value={m.code}>
                {m.name[lang]} · {m.currency}
              </option>
            ))}
          </select>
          <div className="seg">
            {(["en", "zh-Hant", "ja"] as Lang[]).map((l) => (
              <button key={l} className={l === lang ? "on" : ""} onClick={() => patch({ lang: l })} disabled={locked}>
                {LANG_LABEL[l]}
              </button>
            ))}
          </div>
          <button
            className="btn small-btn"
            disabled={locked}
            onClick={() => newDesign(st.design.market, lang, fp.id, st.design.importedFloorplan)}
          >
            {t("newDesign")}
          </button>
          <a className="btn small-btn primary-ghost" href={`/d/${st.design.id}`} target="_blank" rel="noreferrer">
            {t("export")}
          </a>
        </div>
      </header>

      <section className="chat">
        <div className="chat-log">
          {st.design.messages.length === 0 && !pending && (
            <div className="starters">
              {starters(lang, market, !!st.design.importedFloorplan).map((s) => (
                <button key={s} className="starter" onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
          {st.design.messages.map((m, i) => (
            <Bubble key={i} role={m.role} content={m.content} tools={m.tools} lang={lang} />
          ))}
          {pending && (
            <>
              <Bubble role="user" content={pending.user} lang={lang} />
              <Bubble role="assistant" content="" tools={pending.tools} lang={lang} working={t("thinking")} />
            </>
          )}
          {error && <div className="chat-error">{/LLM_API_KEY/.test(error) ? t("noKey") : error}</div>}
          <div ref={chatEnd} />
        </div>
        <form
          className="chat-input"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <textarea
            value={input}
            rows={2}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder={t("placeholder")}
            disabled={locked}
          />
          <button className="btn primary" disabled={locked || !input.trim()}>
            {t("send")}
          </button>
        </form>
      </section>

      <section className="stage" ref={stageRef}>
        <nav className="stage-viewbar" aria-label={t("tab3d")}>
          {([
            ["design", "tab3d"], ["walls", "tabWalls"], ["panorama", "tabPanorama"], ["utilities", "tabUtilities"],
          ] as const).map(([mode, label]) => (
            <button key={mode} className="btn small-btn" aria-pressed={view === mode} onClick={() => { setPhotoRoom(null); setView(mode); }}>{t(label)}</button>
          ))}
        </nav>
        {view === "design" && !photoRoom && (
          <div className="studio-view-actions">
            <button className="top-toggle" onClick={() => setTop((v) => !v)}>{top ? t("viewPersp") : t("viewTop")}</button>
            <button className="photo-btn" onClick={() => setPhotoRoom(defaultRoom.id)}>📷 {t("photo")}</button>
          </div>
        )}
        {view === "panorama" && (
          <div className="panorama-toolbar">
            <label>{t("room")} <select value={activeRoom.id} onChange={(e) => setPanoramaRoom(e.target.value)}>{fp.rooms.map((r) => <option key={r.id} value={r.id}>{r.name[lang]}</option>)}</select></label>
            <button className="btn small-btn" onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void stageRef.current?.requestFullscreen?.().catch(() => {});
            }}>{t("fullscreen")}</button>
            <button className="btn small-btn" onClick={() => setPhotoRoom(activeRoom.id)}>{t("renderPanorama")}</button>
            <span className="muted small">{t("panoramaHint")}</span>
          </div>
        )}
        {photoRoom && (
          <RenderPanel designId={st.design.id} version={JSON.stringify([st.design.placements, st.design.finishes])} fp={fp} roomId={photoRoom} setRoomId={setPhotoRoom} lang={lang} t={t} panorama={view === "panorama"} onClose={() => setPhotoRoom(null)} />
        )}
        <div className="stage-body">
          {(view === "design" || view === "panorama") && (
            <Scene3D floorplan={fp} placements={st.design.placements} catalog={catalog} lang={lang} currency={cur} highlight={hl}
              top={view === "design" && top} finishes={st.design.finishes} panoramaRoom={view === "panorama" ? activeRoom : undefined} />
          )}
          {view === "walls" && <WallReview fp={fp} lang={lang} />}
          {view === "utilities" && <UtilityEditor key={st.design.id + fp.id} fp={fp} lang={lang} initial={st.design.utilityPoints ?? []} onSave={(utilityPoints) => patch({ utilityPoints })} />}
        </div>
        <div className="stage-src muted small">
          {(view === "design" || view === "panorama") && <FinishControls initial={st.design.finishes} lang={lang} disabled={locked} onSave={(finishes) => void patch({ finishes })} />}
          <div>{st.design.importedFloorplan ? fp.source : fp.id.startsWith("realsee-") ? fp.source : t("sampleFp")} · {t("demoData")}</div>
          <HomeVr key={st.design.id} designId={st.design.id} t={t} />
        </div>
      </section>

      <aside className="side">
        <div className="card">
          <h3>{t("budget")}</h3>
          <div className="total">
            {market.currency} {b.totalLocal.toLocaleString()}
          </div>
          {/* 每一项都可以展开看怎么算的 */}
          <div className="lines2">
            {explainBudget(b, market, lang).map((row) => (
              <details key={row.key}>
                <summary>
                  <span>
                    {t(row.key)}
                    {row.key === "freight" && ` · ${b.cbm} m³ · ${b.freightMode === "FCL20" ? `${b.containers}× ${t("fcl")}` : t("lcl")}`}
                  </span>
                  <b>{row.cny !== undefined ? fmt(row.cny) : `${b.leadDays} + ${b.shipDays} ${t("days")}`}</b>
                </summary>
                <p>{row.how}</p>
              </details>
            ))}
          </div>
          <p className="muted tiny">{t("howCalc")}</p>
          <p className="muted tiny">{t("sample")}</p>
        </div>

        {st.compliance.length > 0 && (
          <div className="card">
            <h3>{t("compliance2")}</h3>
            <ul className="comp">
              {st.compliance.map((c, i) => (
                <li key={i} className={c.level} onMouseEnter={() => setHl(c.uid)} onMouseLeave={() => setHl(null)}>
                  {c.message[lang]}
                </li>
              ))}
            </ul>
          </div>
        )}

        {st.design.placements.length > 0 && !pending && <ComparePlans designId={st.design.id} version={JSON.stringify(st.design.placements) + st.design.market + st.design.messages.length} t={t} lang={lang} onApply={setSt} />}

        <AccessCard design={st.design} t={t} onChange={(access) => patch({ access })} />

        {st.design.notes.length > 0 && (
          <div className="card">
            <h3>{t("zhihu")}</h3>
            {st.design.notes.map((n, i) => (
              <a key={i} className="zh-note" href={n.url} target="_blank" rel="noreferrer">
                <blockquote>{n.quote}</blockquote>
                <span className="muted tiny">
                  @{n.author} · ✓ {t("verified")} ↗
                </span>
              </a>
            ))}
          </div>
        )}

        <div className="card">
          <h3>
            {t("items")} · {st.design.placements.length}
          </h3>
          {st.design.placements.length === 0 ? (
            <p className="muted small">{t("empty")}</p>
          ) : (
            <ul className="items-list">
              {st.design.placements.map((p) => {
                const it = catalog.get(p.itemId);
                if (!it) return null;
                return (
                  <li key={p.uid} onMouseEnter={() => setHl(p.uid)} onMouseLeave={() => setHl(null)}>
                    <span className="swatch" style={{ background: it.color }} />
                    <span className="it-name">
                      {it.name[lang]}
                      <span className="muted tiny">
                        {it.city} · {Math.round(it.w * 100)}×{Math.round(it.d * 100)} cm
                      </span>
                    </span>
                    <span className="it-price">{fmt(it.priceCny)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </main>
  );
}

function realseeUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const allowed = /(^|\.)realsee\.(cn|com|ai)$/.test(url.hostname);
    if (allowed && url.protocol === "https:" && !url.username && !url.password && !url.port) return url.href;
  } catch {}
  return null;
}

function HomeVr({ designId, t }: { designId: string; t: (key: keyof typeof T) => string }) {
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
          <input key={url ?? ""} id="home-vr-url" name="vr" type="url" defaultValue={url ?? ""} placeholder="https://realsee.cn/…" required maxLength={2048} />
          <div className="home-vr-actions">
            <button className="btn small-btn primary">{t("vrSave")}</button>
            {url && <button className="btn small-btn" type="button" onClick={() => save(null)}>{t("vrRemove")}</button>}
          </div>
          {error && <div className="error" role="alert">{t(error)}</div>}
        </form>
      </details>
    </div>
  );
}

type VariantInfo = { mode: "save" | "premium"; totalLocal: number; currency: string; swaps: { uid: string }[] };

/** 省钱版 / 当前 / 品质版 三栏对比，一键采用 */
function ComparePlans(props: { designId: string; version: string; t: (k: keyof typeof T) => string; lang: Lang; onApply: (s: State) => void }) {
  const { t } = props;
  const [data, setData] = useState<{ current: number; variants: VariantInfo[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`/api/designs/${props.designId}/variants`)
      .then((r) => r.json())
      .then((j) => live && setData(j))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [props.designId, props.version]);
  if (!data) return null;
  const save = data.variants.find((v) => v.mode === "save");
  const prem = data.variants.find((v) => v.mode === "premium");
  const cur = save?.currency ?? "";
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
              className="btn small-btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const s: State = await fetch(`/api/designs/${props.designId}/variants`, { method: "POST", body: JSON.stringify({ mode: v.mode }) }).then((r) => r.json());
                props.onApply(s);
                setBusy(false);
              }}
            >
              {t("apply")}
            </button>
          </>
        ) : (
          <span className="muted tiny">—</span>
        )
      ) : null}
    </div>
  );
  return (
    <div className="card">
      <h3>{t("compare")}</h3>
      <div className="plans">
        {col(t("planSave"), save?.totalLocal ?? data.current, save)}
        {col(t("planCurrent"), data.current)}
        {col(t("planPremium"), prem?.totalLocal ?? data.current, prem)}
      </div>
    </div>
  );
}

/** 入户门 / 电梯尺寸：大件能不能送进屋 */
function AccessCard({ design, t, onChange }: { design: Design; t: (k: keyof typeof T) => string; onChange: (a: Partial<Access>) => void }) {
  const a = { ...DEFAULT_ACCESS, ...design.access };
  const field = (k: "doorW" | "liftDoorW" | "liftDepth", label: string) => (
    <label className="access-field">
      <span className="muted small">{label}</span>
      <span>
        <input
          type="number"
          min={50}
          max={300}
          step={5}
          defaultValue={Math.round(a[k] * 100)}
          key={`${design.id}-${k}-${a[k]}`}
          onBlur={(e) => {
            const v = Number(e.target.value) / 100;
            if (v && v !== a[k]) onChange({ [k]: v });
          }}
        />{" "}
        cm
      </span>
    </label>
  );
  return (
    <div className="card">
      <h3>{t("access")}</h3>
      {field("doorW", t("doorW"))}
      {field("liftDoorW", t("liftDoorW"))}
      {field("liftDepth", t("liftDepth"))}
      <p className="muted tiny">{t("accessNote")}</p>
    </div>
  );
}

type RenderJob = { id: string; status: "queued" | "running" | "done" | "error"; startedAt?: number; etaSec: number; queue?: number; now?: number; error?: string };

/** 后端效果图：提交任务 → 轮询状态 → 显示服务器渲染好的 PNG */
function RenderPanel(props: { designId: string; version: string; fp: Floorplan; roomId: string; setRoomId: (id: string) => void; lang: Lang; t: (k: keyof typeof T) => string; panorama: boolean; onClose: () => void }) {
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
      const r = await fetch(`/api/designs/${designId}/renders`, { method: "POST", body: JSON.stringify({ roomId, quality: panorama ? "panorama" : quality }) });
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

function Bubble({ role, content, tools, lang, working }: { role: "user" | "assistant"; content: string; tools?: ToolTrace[]; lang: Lang; working?: string }) {
  return (
    <div className={`bubble-row ${role}`}>
      {role === "assistant" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="avatar" src={working ? "/kanshan/sway.gif" : "/kanshan/idle.gif"} width={34} height={34} alt="" />
      )}
      <div className={`bubble ${role}`}>
        {tools && tools.length > 0 && (
          <div className="tools">
            {tools.map((x, i) => (
              <span key={i} className={`tool ${x.ok ? "" : "fail"}`} title={x.summary}>
                {TOOL_LABEL[x.name]?.[lang] ?? x.name}
                {x.summary && ["place_item", "replace_item", "get_budget", "zhihu_experience", "set_market"].includes(x.name) ? ` · ${x.summary}` : ""}
              </span>
            ))}
          </div>
        )}
        {content ? <Markdownish text={content} /> : working ? <span className="muted">{working}</span> : null}
      </div>
    </div>
  );
}

/** 轻量渲染：段落、列表、粗体 */
function Markdownish({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>));
  return (
    <div className="md">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l)))
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ""))}</li>
              ))}
            </ul>
          );
        return <p key={i}>{lines.map((l, j) => [j > 0 && <br key={`b${j}`} />, ...inline(l.replace(/^#+\s*/, ""))])}</p>;
      })}
    </div>
  );
}
