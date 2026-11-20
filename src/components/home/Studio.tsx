"use client";

// 房屋工作台：顶栏切房屋 / 切方案，左边对话，中间 3D / 平面 / 全景 / 效果图，右边到岸价和清单。
// 户型、水电、送货条件属于房屋，在「房屋资料」里改，会同步到这间屋的所有方案。
import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { T, TOOL_LABEL, starters } from "./i18n";
import { DEFAULT_ACCESS, type Access } from "@/lib/home/types";
import { FinishControls, FloorplanImport, UtilityEditor, WallReview } from "./PlanTools";
import { ElectricalPanel } from "./ElectricalPanel";
import { ZhihuSignals } from "./ZhihuBits";
import { explainBudget } from "@/lib/home/budgetExplain";
import type { AgentEvent, Budget, CatalogItem, ChatArtifact, ComplianceIssue, Design, Finishes, Floorplan, ImportedFloorplan, Lang, Market, ToolTrace, UtilityPoint } from "@/lib/home/types";
import type { HomeSummary, PlanSummary } from "@/lib/home/summary";
import { BRIEF_KEY, Brand, Icon, LangSwitch, PlanOutlineSvg, checkLabel, count, money, rememberLang } from "./ui";
import { BudgetExtras, PoolCard, QuotesCard, SimilarCard, TimelineCard, freightLabel } from "./Flow";
import { GlossaryCard, gloss } from "./Gloss";
import { HouseholdCard } from "./Household";
import { NorthArrow } from "./NorthArrow";
import { fmtArea, fmtDims, fmtVolume, inputOf, inputRange, inputUnit, metresFrom, unitsOf } from "@/lib/home/units";
import type { Household, Units } from "@/lib/home/types";

const Scene3D = dynamic(() => import("./Scene3D"), { ssr: false, loading: () => <div className="scene-loading">3D…</div> });

type State = { design: Design; budget: Budget; compliance: ComplianceIssue[] };
type FpSummary = { id: string; name: Record<Lang, string>; blurb: Record<Lang, string>; market?: string; area: number; bedrooms: number };
type Pending = { user: string; tools: ToolTrace[]; artifacts: ChatArtifact[]; rooms?: string[] } | null;
type DesignPatch = { market?: string; lang?: string; floorplanId?: string; access?: Partial<Access>; finishes?: Finishes; utilityPoints?: UtilityPoint[]; electric?: Record<string, unknown> | null; importedFloorplan?: ImportedFloorplan; expectedFloorplanRevision?: number; replacePlan?: boolean; title?: string; moveIn?: string | null; project?: string; orderStage?: { stage: string; done: boolean }; units?: Units; household?: Household; north?: number | null };
type View = "design" | "plan" | "panorama" | "photo" | "walls" | "utilities" | "electrical" | "delivery";
type RenderInfo = { id: string; status: string; quality: string; roomId: string };

const PLAN_VIEWS = [["design", "view3d"], ["plan", "viewPlan"], ["panorama", "view360"], ["photo", "viewPhoto"]] as const;
const HOME_VIEWS = [["walls", "homeWalls"], ["utilities", "tabUtilities"], ["electrical", "tabElectrical"], ["delivery", "homeDelivery"]] as const;
const isHomeView = (v: View) => v === "walls" || v === "utilities" || v === "electrical" || v === "delivery";
const ARTIFACT_LABEL = {
  design: "tab3d", walls: "tabWalls", panorama: "tabPanorama", "panorama-image": "renderPanorama", utilities: "tabUtilities", electrical: "tabElectrical", upload: "uploadPlan",
} as const;
const planKey = (homeId: string) => `kanshan-plan:${homeId}`;
const SEG_COLORS = ["#a9c49f", "#d9b878", "#e7cfa6", "#f5f1ea"];
const KIND_LABEL = { electric: "compliance", access: "access", size: "kindSize", climate: "kindClimate", quarantine: "kindQuarantine", fragile: "kindFragile", local: "kindLocal", household: "kindHousehold" } as const;

class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export default function Studio({ homeId }: { homeId: string }) {
  const [presetFloorplan, setPresetFloorplan] = useState<Floorplan | null>(null);
  const [catalog, setCatalog] = useState<Map<string, CatalogItem>>(new Map());
  const [markets, setMarkets] = useState<Market[]>([]);
  const [home, setHome] = useState<HomeSummary | null>(null);
  const [missing, setMissing] = useState(false);
  const [st, setSt] = useState<State | null>(null);
  const [fpList, setFpList] = useState<FpSummary[]>([]);
  const [view, setView] = useState<View>("design");
  const [panoramaRoom, setPanoramaRoom] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const stageRef = useRef<HTMLElement>(null);
  const [photoRoom, setPhotoRoom] = useState<string | null>(null);
  const [renders, setRenders] = useState<RenderInfo[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState("");
  const [hl, setHl] = useState<string | null>(null);
  const [scope, setScope] = useState<string[]>([]); // 这一轮只改哪些房间；空 = 全屋
  const chatLog = useRef<HTMLDivElement>(null);

  const lang: Lang = st?.design.lang ?? "en";
  const fp = st?.design.awaitingFloorplan ? null : st?.design.importedFloorplan ?? presetFloorplan;
  const readyPlan = fp && (!st?.design.floorplanId || fp.id === st.design.floorplanId) ? fp : null;
  const t = (k: keyof typeof T) => T[k][lang];
  const market = markets.find((m) => m.code === st?.design.market);

  const refreshHome = useCallback(async () => {
    const r = await fetch(`/api/homes/${homeId}`);
    if (r.status === 404) return setMissing(true);
    if (r.ok) setHome(await r.json());
  }, [homeId]);

  // ---------- 打开方案 ----------
  async function openPlan(id: string, opts: { brief?: boolean } = {}) {
    const res = await fetch(`/api/designs/${id}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const s: State = await res.json();
    try {
      localStorage.setItem(planKey(homeId), id);
      rememberLang(s.design.lang);
    } catch {}
    const url = new URL(location.href);
    url.searchParams.set("plan", id);
    history.replaceState(history.state, "", url);
    setPhotoRoom(null);
    setPanoramaRoom("");
    setView("design");
    setError("");
    setInput("");
    setScope([]);
    setSt(s);
    if (opts.brief) {
      let brief: string | null = null;
      try {
        brief = sessionStorage.getItem(BRIEF_KEY(id));
        sessionStorage.removeItem(BRIEF_KEY(id));
      } catch {}
      if (brief && !s.design.messages.length) void send(brief, s);
    }
    return s;
  }

  // ---------- 初始化 ----------
  useEffect(() => {
    (async () => {
      const [list, c, h] = await Promise.all([fetch("/api/floorplan?list=1").then((r) => r.json()), fetch("/api/catalog").then((r) => r.json()), fetch(`/api/homes/${homeId}`)]);
      setFpList(list);
      setCatalog(new Map((c.catalog as CatalogItem[]).map((x) => [x.id, x])));
      setMarkets(c.markets);
      if (!h.ok) return setMissing(true);
      let summary: HomeSummary = await h.json();
      if (!summary.plans.length) {
        let l: Lang = "en";
        try {
          l = (localStorage.getItem("kanshan-lang") as Lang) || "en";
        } catch {}
        await fetch(`/api/homes/${homeId}/designs`, { method: "POST", body: JSON.stringify({ lang: l }) });
        summary = await fetch(`/api/homes/${homeId}`).then((r) => r.json());
      }
      setHome(summary);
      let id = new URLSearchParams(location.search).get("plan");
      if (!id || !summary.plans.some((p) => p.id === id)) {
        try {
          id = localStorage.getItem(planKey(homeId));
        } catch {}
      }
      if (!id || !summary.plans.some((p) => p.id === id)) id = [...summary.plans].sort((a, b) => b.updatedAt - a.updatedAt)[0].id;
      await openPlan(id, { brief: true });
    })().catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeId]);

  // 方案用哪套户型，就加载哪套
  const fpId = st && !st.design.awaitingFloorplan && !st.design.importedFloorplan ? st.design.floorplanId ?? "" : null;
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

  // 已经出过的效果图（显示在舞台下面）
  const designId = st?.design.id;
  useEffect(() => {
    if (!designId || view === "photo") return;
    let live = true;
    fetch(`/api/designs/${designId}/renders`)
      .then((r) => r.json())
      .then((j: { jobs: RenderInfo[] }) => live && setRenders(j.jobs.filter((x) => x.status === "done" && x.quality !== "panorama").slice(0, 3)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [designId, view]);

  async function update(state: State, body: DesignPatch) {
    if (savingRef.current) return null;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/designs/${state.design.id}`, { method: "PATCH", body: JSON.stringify(body) });
      const data: State & { error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setSt(data);
      if (body.floorplanId || body.importedFloorplan) {
        setView(body.importedFloorplan ? "walls" : "design");
        setPhotoRoom(null);
        setPanoramaRoom("");
      }
      if (body.lang) rememberLang(body.lang as Lang);
      void refreshHome();
      return data;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function patch(body: DesignPatch) {
    return st && !pending ? !!(await update(st, body)) : false;
  }

  async function newPlan(from?: string) {
    if (locked) return;
    const r = await fetch(`/api/homes/${homeId}/designs`, { method: "POST", body: JSON.stringify({ lang, from }) });
    if (!r.ok) return setError((await r.json()).error ?? `HTTP ${r.status}`);
    const d: Design = await r.json();
    await refreshHome();
    await openPlan(d.id);
  }

  async function renamePlan(current: PlanSummary | undefined) {
    if (!st) return;
    const title = prompt(t("namePrompt"), current?.title ?? "");
    if (title !== null) await patch({ title });
  }

  async function deletePlan() {
    if (!st || !home || home.plans.length < 2 || !confirm(t("confirmDeletePlan"))) return;
    const r = await fetch(`/api/designs/${st.design.id}`, { method: "DELETE" });
    if (!r.ok) return setError((await r.json()).error ?? `HTTP ${r.status}`);
    const next = home.plans.find((p) => p.id !== st.design.id)!;
    await refreshHome();
    await openPlan(next.id);
  }

  async function renameHome() {
    if (!home) return;
    const name = prompt(t("namePrompt"), home.name);
    if (name === null) return;
    const r = await fetch(`/api/homes/${homeId}`, { method: "PATCH", body: JSON.stringify({ name }) });
    if (r.ok) setHome(await r.json());
  }

  function showArtifact(artifact: ChatArtifact) {
    if (artifact.kind === "upload") return setImportOpen(true);
    if (artifact.kind === "panorama" || artifact.kind === "panorama-image") {
      setView("panorama");
      setPanoramaRoom(artifact.roomId ?? "");
      setPhotoRoom(artifact.kind === "panorama-image" ? artifact.roomId ?? "default" : null);
      return;
    }
    setPhotoRoom(null);
    setView(artifact.kind);
  }

  function switchView(next: View) {
    setPhotoRoom(next === "photo" && readyPlan ? (readyPlan.rooms.find((r) => r.kind === "living") ?? readyPlan.rooms[0]).id : null);
    setView(next);
  }

  const refresh = useCallback(async (id: string) => {
    const res = await fetch(`/api/designs/${id}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const state: State = await res.json();
    setSt(state);
    void refreshHome();
  }, [refreshHome]);

  useEffect(() => {
    const log = chatLog.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [st?.design.messages.length, pending, readyPlan?.id]);

  // ---------- 对话 ----------
  async function send(text: string, base?: State) {
    const current = base ?? st;
    if (!current || pending || savingRef.current || !text.trim()) return;
    if (!base) setInput("");
    let queuedExport: ChatArtifact | undefined;
    const rooms = base ? [] : scope;
    setError("");
    setPending({ user: text, tools: [], artifacts: [], rooms });
    try {
      const res = await fetch(`/api/designs/${current.design.id}/chat`, { method: "POST", body: JSON.stringify({ message: text, ...(rooms.length ? { rooms } : {}) }) });
      if (!res.ok || !res.body) throw new Error((await res.json()).error ?? `HTTP ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let finished = false;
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
          if (e.type === "design") setSt((s) => (s && s.design.id === e.design.id ? { design: e.design, budget: e.budget ?? s.budget, compliance: e.compliance ?? s.compliance } : s));
          if (e.type === "artifact") {
            setPending((p) => (p ? { ...p, artifacts: [...p.artifacts, e.artifact] } : p));
            if (e.artifact.kind === "panorama-image") queuedExport = e.artifact;
            else if (e.artifact.kind !== "upload") showArtifact(e.artifact);
          }
          if (e.type === "done") finished = true;
          if (e.type === "error") throw new Error(e.message);
        }
      }
      if (!finished) throw new Error(t("chatInterrupted"));
      await refresh(current.design.id);
      if (queuedExport) showArtifact(queuedExport);
      setPending(null);
    } catch (e) {
      setError((e as Error).message);
      if (!base) setInput(text);
      await refresh(current.design.id).catch(() => {});
      setPending(null);
    }
  }

  const locked = !!pending || saving;

  if (missing) {
    return (
      <main className="studio-loading">
        <p>{t("homeMissing")}</p>
        <a className="btn-pill primary" href="/">{t("backHomes")}</a>
      </main>
    );
  }
  if (!st || !home) return <main className="studio-loading">{error || t("homeLoading")}</main>;

  const design = st.design;
  const activePlan = home.plans.find((p) => p.id === design.id);
  const planIndex = home.plans.findIndex((p) => p.id === design.id);
  const planLabel = (p: PlanSummary, i: number) => p.title || `${t("plan")} ${i + 1}`;
  const activeTitle = activePlan ? planLabel(activePlan, planIndex) : t("plan");
  const homeTitle = home.name || home.planName?.[lang] || t("untitledHome");
  const b = st.budget;
  const cur = market ? { code: market.currency, perCny: market.perCny } : { code: b.currency, perCny: 1 };
  const fmt = (cny: number) => money(cur.code, cny * cur.perCny);
  const defaultRoom = readyPlan ? readyPlan.rooms.find((room) => room.kind === "living") ?? readyPlan.rooms[0] : null;
  const activeRoom = readyPlan ? readyPlan.rooms.find((room) => room.id === panoramaRoom) ?? defaultRoom : null;
  const check = checkLabel(st.compliance.filter((c) => c.level === "risk").length, st.compliance.filter((c) => c.level === "warn").length, lang, t);
  const units = unitsOf(design);
  const homeMeta = [market?.name[lang], home.outline ? fmtArea(home.outline.area, units) : null].filter(Boolean).join(" · ");
  const roomName = (id: string) => readyPlan?.rooms.find((r) => r.id === id)?.name[lang] ?? id;
  const scoped = readyPlan ? scope.filter((id) => readyPlan.rooms.some((r) => r.id === id)) : [];
  const glossSeen = new Set<string>(); // 预算卡和检查列表里每个术语只标第一次
  const homeView = isHomeView(view);
  const segs = b.totalCny > 0 ? [b.goodsCny, b.originCny + b.shippingCny + b.insuranceCny, b.dutyCny + b.taxCny, b.assemblyCny].map((v) => (v / b.totalCny) * 100) : [];

  const importDialog = importOpen && (
    <FloorplanImport lang={lang} units={units} onClose={() => setImportOpen(false)} onSave={async (plan) => {
      const replacing = !design.awaitingFloorplan;
      if (replacing && !confirm(t("switchFp"))) return false;
      const resume = design.messages.at(-1)?.artifacts?.some((artifact) => artifact.kind === "upload");
      const attached = await update(st, { importedFloorplan: plan, expectedFloorplanRevision: design.floorplanRevision ?? 0, replacePlan: replacing });
      if (!attached) return false;
      setImportOpen(false);
      if (resume) void send(t("continueAfterUpload"), attached);
      return true;
    }} />
  );

  const samplePicker = (
    <label className="inline-field">
      <span>{t("useSample")}</span>
      <select value="" disabled={locked} onChange={(e) => {
        const id = e.target.value;
        if (!id) return;
        if (!design.awaitingFloorplan && !confirm(t("switchFp"))) return;
        void patch({ floorplanId: id });
      }}>
        <option value="" disabled>{t("chooseHome")}</option>
        {fpList.map((f) => <option key={f.id} value={f.id}>{f.name[lang]}</option>)}
      </select>
    </label>
  );

  function resultButtons(artifacts: ChatArtifact[]) {
    if (!artifacts.length) return null;
    return <div className="chat-results">{artifacts.map((artifact, i) => {
      const current = artifact.kind === "upload" || (design.floorplanRevision ?? 0) === artifact.revision;
      return (
        <button key={i} type="button" className="chat-result" disabled={!current || (artifact.kind !== "upload" && !readyPlan) || ((artifact.kind === "upload" || artifact.kind === "panorama-image") && locked)} onClick={() => showArtifact(artifact)}>
          {t(ARTIFACT_LABEL[artifact.kind])}{current ? " ↗" : ` · ${t("previousPlan")}`}
        </button>
      );
    })}</div>;
  }

  return (
    <div className="studio">
      {importDialog}
      <header className="studio-head">
        <Brand label={t("backHomes")} />
        <a className="home-pill" href="/" title={t("backHomes")}>
          <span className="home-pill-thumb">
            {home.cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={home.cover} alt="" />
            ) : home.outline ? <PlanOutlineSvg outline={home.outline} /> : <Icon name="home" />}
          </span>
          <span className="home-pill-text">
            <b>{homeTitle}</b>
            <small>{homeMeta || t("awaitingPlan")}</small>
          </span>
        </a>
        <nav className="plan-tabs" aria-label={t("plan")}>
          {home.plans.map((p, i) => (
            <button key={p.id} type="button" aria-current={p.id === design.id ? "page" : undefined} disabled={locked && p.id !== design.id} onClick={() => p.id !== design.id && void openPlan(p.id)}>
              {planLabel(p, i)}
              {p.risks > 0 && <i className="dot risk" aria-label={count(p.risks, t("risksN"), lang)} />}
            </button>
          ))}
          <button type="button" className="plan-add" aria-label={t("newPlan")} title={t("newPlan")} disabled={locked} onClick={() => void newPlan()}>
            <Icon name="plus" />
          </button>
          <details className="card-menu plan-menu">
            <summary aria-label={t("planActions")}><Icon name="more" /></summary>
            <div>
              <button type="button" disabled={locked} onClick={() => void renamePlan(activePlan)}>{t("renamePlan")}</button>
              <button type="button" disabled={locked} onClick={() => void newPlan(design.id)}>{t("duplicatePlan")}</button>
              <button type="button" className="danger" disabled={locked || home.plans.length < 2} onClick={() => void deletePlan()}>{t("deletePlan")}</button>
            </div>
          </details>
        </nav>
        <div className="studio-head-end">
          <LangSwitch lang={lang} disabled={locked} onChange={(l) => void patch({ lang: l })} />
          <div className="lang-switch" role="group" aria-label={t("unitsLabel")} title={t("unitsLabel")}>
            {(["metric", "imperial"] as const).map((u) => (
              <button key={u} type="button" aria-pressed={units === u} disabled={locked} onClick={() => units !== u && void patch({ units: u })}>
                {u === "metric" ? "cm" : "in"}
              </button>
            ))}
          </div>
          <button type="button" className="btn-pill ghost" aria-pressed={homeView} onClick={() => switchView(homeView ? "design" : "walls")}>
            {homeView ? t("backToPlan") : t("homeInfo")}
          </button>
          <a className="btn-pill primary" href={`/d/${design.id}`} target="_blank" rel="noreferrer">
            <Icon name="download" /> {t("export")}
          </a>
        </div>
      </header>

      <div className="studio-body">
        <section className="chat-card" aria-label={t("kanshan")}>
          <div className="chat-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="chat-avatar" src={pending ? "/kanshan/sway.gif" : "/kanshan/idle.gif"} width={40} height={40} alt="" />
            <div>
              <b>{t("kanshan")}</b>
              <small><i className="dot ok" aria-hidden="true" /> {t("chattingAbout")} · {activeTitle}</small>
            </div>
          </div>
          <div className="chat-log" ref={chatLog} aria-live="polite">
            {!design.messages.length && !pending && (
              <>
                <div className="agent-greeting"><h2>{t("chatWelcome")}</h2><p>{t("chatWelcomeDetail")}</p></div>
                <div className="starters">
                  {(readyPlan && market ? starters(lang, market, !!design.importedFloorplan) : [t("chatExampleStyle"), t("chatExampleBudget")]).map((s) => (
                    <button key={s} type="button" className="starter" disabled={locked} onClick={() => send(s)}>{s}</button>
                  ))}
                </div>
              </>
            )}
            {design.messages.map((m, i) => (
              <div key={i}>
                <Bubble role={m.role} content={m.content} tools={m.tools} lang={lang} rooms={m.rooms?.map(roomName)} onlyLabel={t("scopeOnly")} />
                {m.artifacts && resultButtons(m.artifacts)}
              </div>
            ))}
            {pending && (
              <>
                <Bubble role="user" content={pending.user} lang={lang} rooms={pending.rooms?.map(roomName)} onlyLabel={t("scopeOnly")} />
                <Bubble role="assistant" content="" tools={pending.tools} lang={lang} working={t("thinking")} />
                {resultButtons(pending.artifacts)}
              </>
            )}
            {error && <div className="chat-error" role="alert">{/LLM_API_KEY/.test(error) ? t("noKey") : error}</div>}
          </div>
          <form className="chat-input" onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}>
            {readyPlan && (
              <div className="scope-bar" role="group" aria-label={t("scopeLabel")} title={t("scopeHint")}>
                <span className="muted tiny">{t("scopeLabel")}</span>
                <button type="button" className="scope-chip" aria-pressed={!scoped.length} disabled={locked} onClick={() => setScope([])}>{t("scopeAll")}</button>
                {readyPlan.rooms.map((r) => (
                  <button key={r.id} type="button" className="scope-chip" aria-pressed={scoped.includes(r.id)} disabled={locked}
                    onClick={() => setScope((cur) => {
                      const next = cur.includes(r.id) ? cur.filter((x) => x !== r.id) : [...cur, r.id];
                      // 全部选上等于全屋
                      return next.length >= readyPlan.rooms.length ? [] : next;
                    })}>
                    {r.name[lang]}
                  </button>
                ))}
              </div>
            )}
            <textarea
              aria-label={t("placeholder")}
              maxLength={8000}
              value={input}
              rows={2}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder={scoped.length ? t("scopePlaceholder").replace("{rooms}", scoped.map(roomName).join(lang === "en" ? ", " : "、")) : t("placeholder")}
              disabled={locked}
            />
            <div className="chat-input-bar">
              <button className="icon-btn" type="button" disabled={locked} onClick={() => setImportOpen(true)} aria-label={t("uploadPlan")} title={t("uploadPlan")}><Icon name="plus" /></button>
              <button className="send-btn" disabled={locked || !input.trim()} aria-label={t("send")}><Icon name="send" /></button>
            </div>
          </form>
        </section>

        <section className="stage-col" ref={stageRef} aria-label={homeView ? t("homeInfo") : activeTitle}>
          <div className="stage-card">
            <nav className="stage-nav" aria-label={homeView ? t("homeInfo") : t("plan")}>
              {(homeView ? HOME_VIEWS : PLAN_VIEWS).map(([mode, label]) => (
                <button key={mode} type="button" aria-pressed={view === mode} disabled={!homeView && !readyPlan} onClick={() => switchView(mode)}>{t(label)}</button>
              ))}
            </nav>
            {view === "design" && readyPlan && (
              <span className="stage-badge">{activeTitle} · {count(design.placements.length, t("itemsN"), lang)}</span>
            )}
            {view === "panorama" && activeRoom && readyPlan && !photoRoom && (
              <div className="stage-tools">
                <select aria-label={t("room")} value={activeRoom.id} onChange={(e) => setPanoramaRoom(e.target.value)}>{readyPlan.rooms.map((r) => <option key={r.id} value={r.id}>{r.name[lang]}</option>)}</select>
                <button type="button" onClick={() => {
                  if (document.fullscreenElement) void document.exitFullscreen();
                  else void stageRef.current?.requestFullscreen?.().catch(() => {});
                }}>{t("fullscreen")}</button>
                <button type="button" onClick={() => setPhotoRoom(activeRoom.id)}>{t("renderPanorama")}</button>
              </div>
            )}

            <div className="stage-body">
              {!readyPlan && !homeView && !design.awaitingFloorplan && <div className="scene-loading">3D…</div>}
              {!readyPlan && !homeView && design.awaitingFloorplan && (
                <div className="stage-empty">
                  <span className="drop-icon"><Icon name="upload" size={28} /></span>
                  <p>{t("awaitingStage")}</p>
                  <button type="button" className="btn-pill primary" disabled={locked} onClick={() => setImportOpen(true)}>{t("uploadPlan")}</button>
                  {samplePicker}
                </div>
              )}
              {readyPlan && (view === "design" || view === "plan" || view === "panorama") && (
                <SceneBoundary key={`${design.id}/${design.floorplanRevision ?? 0}/${view === "panorama" ? "pano" : "3d"}`} fallback={
                  <div className="scene-loading scene-unavailable">
                    <p>{t("sceneUnavailable")}</p>
                    <button type="button" className="btn-pill ghost" onClick={() => switchView("walls")}>{t("tabWalls")}</button>
                  </div>
                }>
                  <Scene3D floorplan={readyPlan} placements={design.placements} catalog={catalog} lang={lang} currency={cur} highlight={hl}
                    top={view === "plan"} finishes={design.finishes} panoramaRoom={view === "panorama" ? activeRoom ?? undefined : undefined}
                    units={units} focusRooms={scoped} />
                </SceneBoundary>
              )}
              {readyPlan && photoRoom && (view === "photo" || view === "panorama") && (
                <RenderPanel designId={design.id} version={JSON.stringify([design.placements, design.finishes])} fp={readyPlan} roomId={readyPlan.rooms.find((room) => room.id === photoRoom)?.id ?? activeRoom!.id} setRoomId={setPhotoRoom} lang={lang} t={t} panorama={view === "panorama"} onClose={() => view === "photo" ? switchView("design") : setPhotoRoom(null)} />
              )}
              {view === "walls" && (
                <div className="home-panel">
                  <div className="home-panel-bar">
                    <button type="button" className="btn-pill primary" disabled={locked} onClick={() => setImportOpen(true)}><Icon name="upload" /> {readyPlan ? t("replacePlan") : t("uploadPlan")}</button>
                    {samplePicker}
                  </div>
                  {readyPlan ? (
                    <div className="plan-north-wrap">
                      <WallReview fp={readyPlan} lang={lang} />
                      <NorthArrow deg={design.north} lang={lang} disabled={locked} onChange={(north) => void patch({ north })} />
                    </div>
                  ) : <p className="muted">{t("awaitingStage")}</p>}
                </div>
              )}
              {view === "utilities" && (readyPlan
                ? <UtilityEditor key={`${design.id}/${design.floorplanRevision ?? 0}/${JSON.stringify(design.utilityPoints ?? [])}`} fp={readyPlan} lang={lang} initial={design.utilityPoints ?? []} onSave={(utilityPoints) => patch({ utilityPoints })} />
                : <div className="stage-empty"><p>{t("awaitingStage")}</p></div>)}
              {view === "electrical" && (readyPlan
                ? <div className="home-panel"><ElectricalPanel fp={readyPlan} design={design} lang={lang} catalog={catalog} locked={locked} onSave={(electric) => patch({ electric })} /></div>
                : <div className="stage-empty"><p>{t("awaitingStage")}</p></div>)}
              {view === "delivery" && (
                <div className="home-panel delivery">
                  <div className="soft-card">
                    <div className="row-between">
                      <h3 className="serif">{homeTitle}</h3>
                      <button type="button" className="btn-pill ghost" onClick={() => void renameHome()}>{t("renameHome")}</button>
                    </div>
                    <label className="field">
                      <span>{t("shipTo")}</span>
                      <select value={design.market} disabled={locked} onChange={(e) => patch({ market: e.target.value })}>
                        {markets.map((m) => <option key={m.code} value={m.code}>{m.name[lang]} · {m.currency}</option>)}
                      </select>
                    </label>
                  </div>
                  <AccessCard design={design} t={t} units={units} onChange={(access) => patch({ access })} />
                  <div className="soft-card"><HomeVr key={home.id} designId={home.id} t={t} /></div>
                </div>
              )}
            </div>
          </div>

          {readyPlan && !homeView && (
            <div className="stage-strip">
              <div className="soft-card finish-card">
                <FinishControls initial={design.finishes} lang={lang} disabled={locked} onSave={(finishes) => void patch({ finishes })} />
              </div>
              <div className="render-strip" aria-label={t("renders")}>
                {renders.map((r) => (
                  <a key={r.id} href={`/api/renders/${r.id}/image`} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/renders/${r.id}/image`} alt={readyPlan.rooms.find((x) => x.id === r.roomId)?.name[lang] ?? t("renders")} />
                  </a>
                ))}
                <button type="button" className="render-add" onClick={() => switchView("photo")}>{t("newRender")}</button>
              </div>
            </div>
          )}
          <p className="stage-src muted tiny">{design.importedFloorplan ? readyPlan?.source : t("sampleFp")} · {t("demoData")}</p>
        </section>

        <aside className="inspector" aria-label={t("workspaceDetails")}>
          <div className="dark-card budget-card">
            <div className="row-between">
              <span className="on-dark-muted">{t("landedTotal")}</span>
              {b.lines.length > 0 && <span className={`chip ${check.tone}`}>{check.text}</span>}
            </div>
            <div className="big-money on-dark">
              <small>{cur.code}</small>
              <b>{Math.round(b.totalLocal).toLocaleString("en")}</b>
            </div>
            {segs.length > 0 && (
              <div className="seg-bar" aria-hidden="true">
                {segs.map((w, i) => <i key={i} style={{ width: `${w}%`, background: SEG_COLORS[i] }} />)}
              </div>
            )}
            {market && <BudgetExtras b={b} market={market} lang={lang} t={t} />}
            <div className="budget-lines">
              {explainBudget(b, market!, lang).map((row) => (
                <details key={row.key}>
                  <summary>
                    <span>
                      {gloss(t(row.key), lang, glossSeen)}
                      {row.key === "freight" && <> · {fmtVolume(b.cbm, units)} · {gloss(freightLabel(b, t), lang, glossSeen)}</>}
                    </span>
                    <b>{row.cny !== undefined ? fmt(row.cny) : `${b.leadDays} + ${b.shipDays} ${t("days")}`}</b>
                  </summary>
                  <p>{gloss(row.how, lang, glossSeen)}</p>
                </details>
              ))}
            </div>
            <p className="on-dark-muted tiny">{t("howCalc")}</p>
          </div>

          {st.compliance.length > 0 && (
            <div className="soft-card">
              <h3 className="serif">{t("compliance2")}</h3>
              <ul className="checks">
                {st.compliance.map((c, i) => (
                  <li key={i} className={c.level} onMouseEnter={() => setHl(c.uid)} onMouseLeave={() => setHl(null)}>
                    <span className="check-tag">{c.level === "risk" ? "RISK" : c.level === "warn" ? "CHECK" : t("tagNote")} · {t(KIND_LABEL[c.kind])}</span>
                    <span>{gloss(c.message[lang], lang, glossSeen)}</span>
                  </li>
                ))}
              </ul>
              {!pending && <ZhihuSignals designId={design.id} issues={st.compliance} lang={lang} labels={Object.fromEntries(Object.entries(KIND_LABEL).map(([k, v]) => [k, t(v)]))} />}
            </div>
          )}

          <HouseholdCard key={design.homeId} value={design.household} t={t} lang={lang} locked={locked} onSave={(household) => patch({ household })}
            rooms={readyPlan?.rooms.filter((r) => r.kind === "bedroom" || r.kind === "other" || r.kind === "living").map((r) => ({ id: r.id, name: r.name[lang] }))} />

          {design.placements.length > 0 && !pending && <ComparePlans designId={design.id} version={JSON.stringify(design.placements) + design.market + design.messages.length + JSON.stringify(design.quotes ?? [])} t={t} lang={lang} currency={b.currency} onApply={(s) => { setSt(s); void refreshHome(); }} />}

          {design.placements.length > 0 && market && (() => {
            const flow = { st, market, lang, t, locked, onState: (s: State) => { setSt(s); void refreshHome(); }, patch: (body: Record<string, unknown>) => patch(body as DesignPatch) };
            return (
              <>
                <TimelineCard {...flow} />
                <PoolCard {...flow} />
                <QuotesCard {...flow} />
              </>
            );
          })()}
          {readyPlan && market && !pending && <SimilarCard st={st} market={market} lang={lang} t={t} locked={locked} onState={(s) => { setSt(s); void refreshHome(); }} patch={(body) => patch(body as DesignPatch)} />}

          <div className="soft-card">
            <div className="row-between">
              <h3 className="serif">{t("items")}</h3>
              <span className="muted small">{count(design.placements.length, t("itemsN"), lang)}</span>
            </div>
            {design.placements.length === 0 ? (
              <p className="muted small">{t("empty")}</p>
            ) : (
              <ul className="items-list">
                {design.placements.map((p) => {
                  const it = catalog.get(p.itemId);
                  if (!it) return null;
                  const flagged = st.compliance.some((c) => c.uid === p.uid && c.level === "risk");
                  return (
                    <li key={p.uid} className={flagged ? "flagged" : ""} onMouseEnter={() => setHl(p.uid)} onMouseLeave={() => setHl(null)}>
                      <span className="swatch" style={{ background: it.color }} />
                      <span className="it-name">
                        {it.name[lang]}
                        <small>{it.city} · {fmtDims([it.w, it.d], units)}{readyPlan && scoped.length ? ` · ${roomName(p.roomId)}` : ""}</small>
                      </span>
                      <span className="it-price">{fmt(it.priceCny)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {design.notes.length > 0 && (
            <div className="green-card">
              <span className="eyebrow">{t("zhihu")}</span>
              {design.notes.map((n, i) => (
                <a key={i} className="zh-note" href={n.url} target="_blank" rel="noreferrer">
                  {n.stance && <span className={`chip ${n.stance === "pro" ? "ok" : "warn"}`}>{t(n.stance === "pro" ? "stancePro" : "stanceCon")}{n.decision ? ` · ${n.decision}` : ""}</span>}
                  <blockquote>「{n.quote}」</blockquote>
                  <span>@{n.author} · ✓ {t("verified")} ↗</span>
                </a>
              ))}
            </div>
          )}
          <GlossaryCard lang={lang} title={t("glossary")} hint={t("glossaryHint")} />
          <p className="muted tiny">{t("sample")}</p>
        </aside>
      </div>
    </div>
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
function ComparePlans(props: { designId: string; version: string; t: (k: keyof typeof T) => string; lang: Lang; currency: string; onApply: (s: State) => void }) {
  const { t } = props;
  const [data, setData] = useState<{ current: number; variants: VariantInfo[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState("");
  const [fit, setFit] = useState<(VariantInfo & { reached: boolean; target: number }) | null>(null);
  useEffect(() => setFit(null), [props.version]);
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
              className="btn-pill ghost small"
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
    <div className="soft-card">
      <h3 className="serif">{t("compare")}</h3>
      <div className="plans">
        {col(t("planSave"), save?.totalLocal ?? data.current, save)}
        {col(t("planCurrent"), data.current)}
        {col(t("planPremium"), prem?.totalLocal ?? data.current, prem)}
      </div>
      <form className="fit-row" onSubmit={async (e) => {
        e.preventDefault();
        const n = Number(target);
        if (!(n > 0)) return;
        setBusy(true);
        const j = await fetch(`/api/designs/${props.designId}/variants?target=${n}`).then((r) => r.json()).catch(() => null);
        setFit(j?.fit ?? null);
        setBusy(false);
      }}>
        <span className="muted small">{t("fitBudget")}</span>
        <input type="number" min={1} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder={props.currency} aria-label={t("fitBudget")} />
        <button className="btn-pill ghost small" disabled={busy || !(Number(target) > 0)}>{t("fitGo")}</button>
      </form>
      {fit && (
        <div className="fit-result small">
          <b>{props.currency} {Math.round(fit.totalLocal).toLocaleString("en")}</b> · {fit.swaps.length} {t("swapsN")}
          {!fit.reached && <p className="muted tiny">{t("notReached")}</p>}
          {fit.swaps.length > 0 && (
            <button type="button" className="btn-pill primary small" disabled={busy} onClick={async () => {
              setBusy(true);
              const s: State = await fetch(`/api/designs/${props.designId}/variants`, { method: "POST", body: JSON.stringify({ mode: "fit", target: fit.target }) }).then((r) => r.json());
              props.onApply(s);
              setBusy(false);
            }}>{t("apply")}</button>
          )}
        </div>
      )}
    </div>
  );
}

/** 入户门 / 电梯尺寸：大件能不能送进屋 */
function AccessCard({ design, t, units, onChange }: { design: Design; t: (k: keyof typeof T) => string; units: Units; onChange: (a: Partial<Access>) => void }) {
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
          defaultValue={inputOf(a[k], units)}
          key={`${design.id}-${k}-${a[k]}-${units}`}
          onBlur={(e) => {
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

function Bubble({ role, content, tools, lang, working, rooms, onlyLabel }: { role: "user" | "assistant"; content: string; tools?: ToolTrace[]; lang: Lang; working?: string; rooms?: string[]; onlyLabel?: string }) {
  return (
    <div className={`bubble-row ${role}`}>
      {role === "assistant" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="avatar" src={working ? "/kanshan/sway.gif" : "/kanshan/idle.gif"} width={34} height={34} alt="" />
      )}
      <div className={`bubble ${role}`}>
        {rooms && rooms.length > 0 && <span className="bubble-scope">{onlyLabel} · {rooms.join(lang === "en" ? ", " : "、")}</span>}
        {tools && tools.length > 0 && (
          <div className="tools">
            {tools.map((x, i) => (
              <span key={i} className={`tool ${x.ok ? "" : "fail"}`} title={x.summary}>
                {TOOL_LABEL[x.name]?.[lang] ?? x.name}
                {x.summary && ["place_item", "replace_item", "get_budget", "zhihu_experience", "set_market", "set_move_in", "fit_budget", "pool_estimate", "find_similar", "zhihu_perspectives", "set_household"].includes(x.name) ? ` · ${x.summary}` : ""}
              </span>
            ))}
          </div>
        )}
        {content ? <Markdownish text={content} lang={role === "assistant" ? lang : undefined} /> : working ? <span className="muted">{working}</span> : null}
      </div>
    </div>
  );
}

/** 轻量渲染：段落、列表、粗体；传了 lang 就给术语加白话解释（每条回复每个术语只标一次） */
function Markdownish({ text, lang }: { text: string; lang?: Lang }) {
  const blocks = text.split(/\n{2,}/);
  const seen = new Set<string>();
  const plain = (s: string) => (lang ? gloss(s, lang, seen) : s);
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{plain(p.slice(2, -2))}</b> : <span key={i}>{plain(p)}</span>));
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
