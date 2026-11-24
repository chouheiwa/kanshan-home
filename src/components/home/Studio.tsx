"use client";

// 房屋工作台：顶栏切房屋 / 切方案，左边对话，中间 3D / 平面 / 全景 / 效果图，右边到岸价和清单。
// 户型、水电、送货条件属于房屋，在「房屋资料」里改，会同步到这间屋的所有方案。
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { T, starters } from "./i18n";
import type { Access } from "@/lib/home/types";
import { electricalPlan } from "@/lib/home/electric/plan";
import { CLASS_COLOUR } from "@/lib/home/electric/labels";
import { plumbingPlan } from "@/lib/home/plumbing/plan";
import { PLUMB_COLOUR } from "@/lib/home/plumbing/labels";
import { FinishControls, FloorplanImport, UtilityEditor, WallReview } from "./PlanTools";
import { ElectricalPanel, type MepSubTab } from "./ElectricalPanel";
import { ZhihuSignals } from "./ZhihuBits";
import { GroupOrderCard } from "./GroupOrderCard";
import { AccessCard, AdvisoryCard, ComparePlans, HomeVr } from "./StudioCards";
import { RenderPanel } from "./RenderPanel";
import { Bubble } from "./ChatBubble";
import { FeedbackWidget } from "./Feedback";
import { QuoteGloss } from "./QuoteGloss";
import { explainBudget } from "@/lib/home/budgetExplain";
import type { AgentEvent, Budget, CatalogItem, ChatArtifact, ComplianceIssue, Design, Finishes, Floorplan, ImportedFloorplan, Lang, Market, Placement, ToolTrace, UtilityPoint } from "@/lib/home/types";
import type { HomeSummary, PlanSummary } from "@/lib/home/summary";
import { BRIEF_KEY, Brand, Icon, LangSwitch, PlanOutlineSvg, checkLabel, count, money, rememberLang } from "./ui";
import { BudgetExtras, FreightQuoteCard, PoolCard, QuotesCard, SetMatchCard, SimilarCard, TimelineCard, freightLabel } from "./Flow";
import { GlossaryCard, gloss } from "./Gloss";
import { HouseholdCard } from "./Household";
import { NorthArrow } from "./NorthArrow";
import { Kanshan } from "./Kanshan";
import { useActionDialog } from "./ActionDialog";
import { fmtArea, fmtDims, fmtVolume, inputOf, inputRange, inputUnit, metresFrom, unitsOf } from "@/lib/home/units";
import { issueKey, suggestFixes } from "@/lib/home/fixes";
import type { Household, Units } from "@/lib/home/types";

const Scene3D = dynamic(() => import("./Scene3D"), { ssr: false, loading: () => <div className="scene-loading">3D…</div> });

type State = { design: Design; budget: Budget; compliance: ComplianceIssue[] };
type FpSummary = { id: string; name: Record<Lang, string>; blurb: Record<Lang, string>; market?: string; area: number; bedrooms: number };
type Pending = { user: string; tools: ToolTrace[]; artifacts: ChatArtifact[]; rooms?: string[]; since: number; streamed?: string } | null;
type InspectorTab = "plan" | "check" | "order" | "tools";
type DesignPatch = { market?: string; lang?: string; floorplanId?: string; access?: Partial<Access>; finishes?: Finishes; utilityPoints?: UtilityPoint[]; electric?: Record<string, unknown> | null; importedFloorplan?: ImportedFloorplan; expectedFloorplanRevision?: number; replacePlan?: boolean; title?: string; moveIn?: string | null; project?: string; orderStage?: { stage: string; done: boolean }; movePlacement?: { uid: string; x: number; z: number }; applyFix?: { uid: string; toItemId: string }; restore?: { placements: Placement[]; finishes?: Finishes }; gallery?: boolean; units?: Units; household?: Household; north?: number | null };
type View = "design" | "plan" | "panorama" | "photo" | "walls" | "utilities" | "electrical" | "delivery";
type RenderInfo = { id: string; status: string; quality: string; roomId: string };

const PLAN_VIEWS = [["design", "view3d"], ["plan", "viewPlan"], ["panorama", "view360"], ["photo", "viewPhoto"]] as const;
const HOME_VIEWS = [["walls", "homeWalls"], ["utilities", "tabUtilities"], ["electrical", "tabElectrical"], ["delivery", "homeDelivery"]] as const;
const isHomeView = (v: View) => v === "walls" || v === "utilities" || v === "electrical" || v === "delivery";
const ARTIFACT_LABEL = {
  design: "tab3d", walls: "tabWalls", panorama: "tabPanorama", "panorama-image": "renderPanorama", utilities: "tabUtilities", electrical: "tabElectrical", plumbing: "tabPlumbing", upload: "uploadPlan",
} as const;

async function readError(res: Response): Promise<string> {
  const txt = await res.text().catch(() => "");
  try {
    const parsed = JSON.parse(txt) as { error?: string };
    if (parsed?.error) return parsed.error;
  } catch {}
  return `HTTP ${res.status}`;
}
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
  const [tab, setTab] = useState<InspectorTab>("plan");
  const [xray, setXray] = useState(false); // 3D 水电透视模式
  const [mepTab, setMepTab] = useState<MepSubTab>("electric");
  const [utilityKind, setUtilityKind] = useState<UtilityPoint["kind"] | undefined>(undefined);
  const [cloningDemo, setCloningDemo] = useState(false);
  const [kanshanWave, setKanshanWave] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "warn" } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatLog = useRef<HTMLDivElement>(null);

  const flashKanshan = useCallback((text: string, tone: "ok" | "warn" = "ok") => {
    setToast({ text, tone });
    if (tone === "ok") setKanshanWave(true);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setToast(null);
      setKanshanWave(false);
    }, 4500);
  }, []);

  const lang: Lang = st?.design.lang ?? "en";
  const fp = st?.design.awaitingFloorplan ? null : st?.design.importedFloorplan ?? presetFloorplan;
  const readyPlan = fp && (!st?.design.floorplanId || fp.id === st.design.floorplanId) ? fp : null;
  const dPlacements = st?.design.placements;
  const dUtilityPoints = st?.design.utilityPoints;
  const dElectric = st?.design.electric;
  const dMarket = st?.design.market;
  const elecPlan = useMemo(() => {
    if (!xray || !readyPlan || !dPlacements || !dMarket) return null;
    return electricalPlan({ fp: readyPlan, placements: dPlacements, utilityPoints: dUtilityPoints, settings: dElectric, market: dMarket, lookup: (id) => catalog.get(id) });
  }, [xray, readyPlan, dPlacements, dUtilityPoints, dElectric, dMarket, catalog]);
  const plumbPlan = useMemo(() => {
    if (!xray || !readyPlan || !dMarket) return null;
    return plumbingPlan({ fp: readyPlan, utilityPoints: dUtilityPoints, settings: dElectric, market: dMarket });
  }, [xray, readyPlan, dUtilityPoints, dElectric, dMarket]);
  const mepPlans = useMemo(() => (elecPlan && plumbPlan ? { electrical: elecPlan, plumbing: plumbPlan } : null), [elecPlan, plumbPlan]);
  const t = (k: keyof typeof T) => T[k][lang];
  const { confirm: askConfirm, prompt: askPrompt, dialog: actionDialog } = useActionDialog(t);
  const chatAbort = useRef<AbortController | null>(null);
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
        await fetch(`/api/homes/${homeId}/designs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang: l }) });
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
      const res = await fetch(`/api/designs/${state.design.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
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

  // ---------- 撤销（会话级快照栈）与 3D 拖拽 ----------
  const undoStack = useRef<{ placements: Placement[]; finishes?: Finishes }[]>([]);
  const undoing = useRef(false);
  const prevSnap = useRef<{ id: string; key: string; placements: Placement[]; finishes?: Finishes } | null>(null);
  const [undoN, setUndoN] = useState(0);
  useEffect(() => {
    if (!st) return;
    const d = st.design;
    const key = `${JSON.stringify(d.placements)}|${JSON.stringify(d.finishes ?? null)}`;
    const prev = prevSnap.current;
    if (prev && prev.id === d.id && prev.key !== key) {
      if (!undoing.current) {
        undoStack.current.push({ placements: prev.placements, finishes: prev.finishes });
        if (undoStack.current.length > 20) undoStack.current.shift();
        setUndoN(undoStack.current.length);
      }
      undoing.current = false;
    } else if (!prev || prev.id !== d.id) {
      undoStack.current = [];
      setUndoN(0);
    }
    prevSnap.current = { id: d.id, key, placements: d.placements, finishes: d.finishes };
  }, [st?.design.id, st?.design.placements, st?.design.finishes]);

  async function undo() {
    if (!st || locked) return;
    const snap = undoStack.current.pop();
    if (!snap) return;
    setUndoN(undoStack.current.length);
    undoing.current = true;
    try {
      const res = await fetch(`/api/designs/${st.design.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ restore: snap }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setSt(data);
    } catch (e) {
      undoStack.current.push(snap);
      setUndoN(undoStack.current.length);
      undoing.current = false;
      setError((e as Error).message);
    }
  }

  async function moveItem(uid: string, x: number, z: number) {
    if (!st || locked) return;
    const prev = st;
    // 乐观更新时不入撤销栈，等服务端校验通过后再记录，避免非法回弹污染撤销栈
    undoing.current = true;
    setSt({ ...st, design: { ...st.design, placements: st.design.placements.map((p) => (p.uid === uid ? { ...p, x, z } : p)) } });
    try {
      const res = await fetch(`/api/designs/${st.design.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ movePlacement: { uid, x, z } }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      undoStack.current.push({ placements: prev.design.placements, finishes: prev.design.finishes });
      if (undoStack.current.length > 20) undoStack.current.shift();
      setUndoN(undoStack.current.length);
      undoing.current = true;
      setSt(data);
    } catch (e) {
      undoing.current = true;
      setSt(prev);
      setError((e as Error).message);
      flashKanshan(t("kanshanBlocked"), "warn");
    }
  }

  async function applyFix(uid: string, toItemId: string) {
    if (!st || locked) return;
    const ok = await patch({ applyFix: { uid, toItemId } });
    if (ok) flashKanshan(t("kanshanFixed"), "ok");
  }

  async function newPlan(from?: string) {
    if (locked) return;
    const r = await fetch(`/api/homes/${homeId}/designs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang, from }) });
    if (!r.ok) return setError((await r.json()).error ?? `HTTP ${r.status}`);
    const d: Design = await r.json();
    await refreshHome();
    await openPlan(d.id);
  }

  async function renamePlan(current: PlanSummary | undefined) {
    if (!st) return;
    const title = await askPrompt(t("namePrompt"), current?.title ?? "");
    if (title !== null) await patch({ title });
  }

  async function deletePlan() {
    if (!st || !home || home.plans.length < 2 || !(await askConfirm(t("confirmDeletePlan"), { danger: true }))) return;
    const r = await fetch(`/api/designs/${st.design.id}`, { method: "DELETE" });
    if (!r.ok) return setError((await r.json()).error ?? `HTTP ${r.status}`);
    const next = home.plans.find((p) => p.id !== st.design.id)!;
    await refreshHome();
    await openPlan(next.id);
  }

  async function renameHome() {
    if (!home) return;
    const name = await askPrompt(t("namePrompt"), home.name);
    if (name === null) return;
    const r = await fetch(`/api/homes/${homeId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    if (r.ok) setHome(await r.json());
  }

  function showArtifact(artifact: ChatArtifact) {
    if (artifact.kind === "upload") return setImportOpen(true);
    if (artifact.kind === "plumbing") {
      setPhotoRoom(null);
      setMepTab("plumbing");
      setView("electrical");
      return;
    }
    if (artifact.kind === "electrical") {
      setPhotoRoom(null);
      setMepTab("electric");
      setView("electrical");
      return;
    }
    if (artifact.kind === "panorama" || artifact.kind === "panorama-image") {
      setView("panorama");
      setPanoramaRoom(artifact.roomId ?? "");
      setPhotoRoom(artifact.kind === "panorama-image" ? artifact.roomId ?? "default" : null);
      return;
    }
    setPhotoRoom(null);
    setView(artifact.kind);
  }

  function openUtilities(kind?: UtilityPoint["kind"]) {
    setUtilityKind(kind);
    switchView("utilities");
  }

  async function cloneThisDemo() {
    if (!home || cloningDemo) return;
    setCloningDemo(true);
    try {
      const r = await fetch(`/api/homes/${home.id}/clone`, { method: "POST" });
      if (!r.ok) {
        setError(await readError(r));
        return;
      }
      const created = (await r.json()) as { home: { id: string }; design: { id: string } };
      location.href = `/h/${created.home.id}?plan=${created.design.id}`;
    } finally {
      setCloningDemo(false);
    }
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
    const controller = new AbortController();
    chatAbort.current = controller;
    setError("");
    setPending({ user: text, tools: [], artifacts: [], rooms, since: Date.now() });
    try {
      const res = await fetch(`/api/designs/${current.design.id}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, ...(rooms.length ? { rooms } : {}) }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw new Error(await readError(res));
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
          if (e.type === "delta") setPending((p) => (p ? { ...p, streamed: (p.streamed ?? "") + e.content } : p));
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
      const refreshed = await fetch(`/api/designs/${current.design.id}`).then((r) => (r.ok ? r.json() : null)) as State | null;
      if (refreshed) {
        setSt(refreshed);
        void refreshHome();
        if (refreshed.budget.savingPct >= 30 && refreshed.design.placements.length > 0) {
          flashKanshan(t("kanshanSaved").replace("{pct}", String(refreshed.budget.savingPct)), "ok");
        }
      } else {
        await refresh(current.design.id);
      }
      if (queuedExport) showArtifact(queuedExport);
      setPending(null);
    } catch (e) {
      if (controller.signal.aborted) {
        setError(t("chatStopped"));
      } else {
        setError((e as Error).message);
      }
      if (!base) setInput(text);
      await refresh(current.design.id).catch(() => {});
      setPending(null);
    } finally {
      if (chatAbort.current === controller) chatAbort.current = null;
    }
  }

  const isDemoReadOnly = !!home?.isDemo;
  const locked = !!pending || saving || isDemoReadOnly;

  if (missing) {
    return (
      <main className="studio-loading">
        <Kanshan mood="idle" size={120} />
        <p>{t("homeMissing")}</p>
        <a className="btn-pill primary" href="/">{t("backHomes")}</a>
      </main>
    );
  }
  if (!st || !home) return <main className="studio-loading"><Kanshan mood={error ? "idle" : "working"} size={96} /><span>{error || t("homeLoading")}</span></main>;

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
      if (replacing && !(await askConfirm(t("switchFp"), { danger: true }))) return false;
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
      <select value="" disabled={locked} onChange={async (e) => {
        const id = e.target.value;
        if (!id) return;
        if (!design.awaitingFloorplan && !(await askConfirm(t("switchFp"), { danger: true }))) return;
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
      {actionDialog}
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
      {isDemoReadOnly && (
        <div className="demo-banner" role="status">
          <span>✨ {t("demoReadOnlyBanner")}</span>
          <button type="button" className="btn-pill primary small" disabled={cloningDemo} onClick={() => void cloneThisDemo()}>
            {cloningDemo ? t("cloningDemo") : t("cloneDemo")}
          </button>
        </div>
      )}

      <div className="studio-body">
        <section className="chat-card" aria-label={t("kanshan")}>
          <div className="chat-head">
            <Kanshan mood={pending ? "working" : kanshanWave ? "wave" : "idle"} size={40} className="chat-avatar" />
            <div>
              <b>{t("kanshan")}</b>
              <small><i className="dot ok" aria-hidden="true" /> {t("chattingAbout")} · {activeTitle}</small>
            </div>
          </div>
          <div className="chat-log" ref={chatLog} aria-live="polite">
            {!design.messages.length && !pending && (
              <>
                <div className="agent-greeting">
                  <Kanshan mood="wave" size={96} className="greeting-kanshan" alt={t("kanshan")} />
                  <div>
                    <h2>{t("chatWelcome")}</h2>
                    <p className="kanshan-intro">{t("kanshanIntro")}</p>
                    <p>{t("chatWelcomeDetail")}</p>
                  </div>
                </div>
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
                <Bubble role="assistant" content={pending.streamed ?? ""} tools={pending.tools} lang={lang} working={pending.streamed ? undefined : t("thinking")} since={pending.since} />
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
              {pending ? (
                <button className="btn-pill ghost small stop-btn" type="button" onClick={() => chatAbort.current?.abort()}>
                  ■ {t("stop")}
                </button>
              ) : (
                <button className="send-btn" disabled={locked || !input.trim()} aria-label={t("send")}><Icon name="send" /></button>
              )}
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
            {(view === "design" || view === "plan") && readyPlan && (
              <span className="stage-badge">
                {activeTitle} · {count(design.placements.length, t("itemsN"), lang)}
                <button type="button" className={`xray-btn${xray ? " on" : ""}`} aria-pressed={xray} onClick={() => setXray((v) => !v)}>
                  ⚡ {xray ? t("mepXrayOn") : t("mepXray")}
                </button>
                {undoN > 0 && <button type="button" className="undo-btn" disabled={locked} onClick={() => void undo()}>↩ {t("undo")}</button>}
              </span>
            )}
            {(view === "design" || view === "plan") && readyPlan && xray && (
              <>
                {mepPlans && !mepPlans.electrical.panel && !mepPlans.plumbing.supply && !mepPlans.plumbing.stacks.length && (
                  <div className="xray-empty" role="status">
                    <span>{t("mepXrayEmpty")}</span>
                    <button type="button" onClick={() => openUtilities("panel")}>{t("goMarkOrigins")}</button>
                  </div>
                )}
                <div className="xray-legend" aria-hidden="true">
                  <span><i style={{ background: CLASS_COLOUR.lighting }} />{t("mepPower")}</span>
                  <span><i style={{ background: CLASS_COLOUR.data }} />{t("mepData")}</span>
                  <span><i style={{ background: PLUMB_COLOUR.cold }} />{t("mepCold")}</span>
                  <span><i style={{ background: PLUMB_COLOUR.hot }} />{t("mepHot")}</span>
                  <span><i style={{ background: PLUMB_COLOUR.drain }} />{t("mepDrain")}</span>
                </div>
              </>
            )}
            {(view === "design" || view === "plan") && readyPlan && !locked && design.placements.length > 0 && (
              <p className="drag-hint">{t("dragHint")}</p>
            )}
            {toast && (
              <div className={`kanshan-toast ${toast.tone}`} role="status">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={toast.tone === "ok" ? "/kanshan/wave.gif" : "/kanshan/sway.gif"} width={28} height={28} alt="" />
                <span>{toast.text}</span>
              </div>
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
                    onMove={(view === "design" || view === "plan") && !locked ? (uid, x, z) => void moveItem(uid, x, z) : undefined}
                    units={units} focusRooms={scoped} xray={xray && (view === "design" || view === "plan")} mep={mepPlans} ceilingH={design.electric?.ceilingH} />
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
                ? <UtilityEditor key={`${design.id}/${design.floorplanRevision ?? 0}/${JSON.stringify(design.utilityPoints ?? [])}`} fp={readyPlan} lang={lang} initial={design.utilityPoints ?? []} initialKind={utilityKind} onSave={(utilityPoints) => patch({ utilityPoints })} />
                : <div className="stage-empty"><p>{t("awaitingStage")}</p></div>)}
              {view === "electrical" && (readyPlan
                ? <div className="home-panel"><ElectricalPanel fp={readyPlan} design={design} lang={lang} catalog={catalog} locked={locked} initialTab={mepTab} onOpenUtilities={openUtilities} onSave={(electric) => patch({ electric })} /></div>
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
                {design.estateId && (
                  <button type="button" className="render-add" disabled={locked} onClick={() => void patch({ gallery: !design.gallery })}>
                    {design.gallery ? t("galleryShared") : t("galleryShare")}
                  </button>
                )}
              </div>
            </div>
          )}
          <p className="stage-src muted tiny">{design.importedFloorplan ? readyPlan?.source : t("sampleFp")} · {t("demoData")}</p>
        </section>

        <aside className="inspector" aria-label={t("workspaceDetails")}>
          <div className="dark-card budget-card">
            <div className="row-between">
              <span className="on-dark-muted">{t("landedTotal")}</span>
              {b.lines.length > 0 && (
                <button type="button" className={`chip ${check.tone} chip-clickable`} onClick={() => setTab("check")}>
                  {check.text}
                </button>
              )}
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

          {(() => {
            const issueCount = st.compliance.filter((c) => c.level === "risk" || c.level === "warn").length;
            const fbCount = Object.values(design.feedback ?? {}).reduce((s, f) => s + f.up + f.down + f.comments.length, 0);
            const orderBadge = (design.quotes?.length ?? 0);
            const fixes = suggestFixes(design, st.compliance);
            const debates = new Map<string, { decision: string; pro: typeof design.notes; con: typeof design.notes }>();
            const plainNotes: typeof design.notes = [];
            for (const n of design.notes) {
              if (n.stance) {
                const k = n.decision || n.query;
                const g = debates.get(k) ?? { decision: k, pro: [], con: [] };
                (n.stance === "pro" ? g.pro : g.con).push(n);
                debates.set(k, g);
              } else {
                plainNotes.push(n);
              }
            }
            const flow = market ? { st, market, lang, t, locked, onState: (s: State) => { setSt(s); void refreshHome(); }, patch: (body: Record<string, unknown>) => patch(body as DesignPatch) } : null;
            return (
              <>
                <nav className="inspector-tabs" role="tablist" aria-label={t("workspaceDetails")}>
                  {([
                    ["plan", t("tabPlan"), design.placements.length || 0, "plain"],
                    ["check", t("tabCheck"), issueCount, issueCount > 0 ? "risk" : "ok"],
                    ["order", t("tabOrder"), orderBadge, "plain"],
                    ["tools", t("tabTools"), fbCount, "plain"],
                  ] as const).map(([id, label, badge, tone]) => (
                    <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                      <span>{label}</span>
                      {badge > 0 && <em className={`tab-badge ${tone}`}>{badge}</em>}
                    </button>
                  ))}
                </nav>

                {tab === "plan" && (
                  <>
                    {design.placements.length > 0 && !pending && (
                      <ComparePlans designId={design.id} version={JSON.stringify(design.placements) + design.market + design.messages.length + JSON.stringify(design.quotes ?? [])} rooms={scoped} roomNames={scoped.map(roomName)} t={t} lang={lang} currency={b.currency} onApply={(s) => { setSt(s); void refreshHome(); }} />
                    )}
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
                    <GlossaryCard lang={lang} title={t("glossary")} hint={t("glossaryHint")} />
                  </>
                )}

                {tab === "check" && (
                  <>
                    <div className="soft-card">
                      <h3 className="serif">{t("compliance2")}</h3>
                      {st.compliance.length === 0 ? (
                        <p className="muted small">{t("noChecksYet")}</p>
                      ) : (
                        <ul className="checks">
                          {st.compliance.map((c, i) => {
                            const fix = fixes[issueKey(c)];
                            return (
                              <li key={i} className={c.level} onMouseEnter={() => setHl(c.uid)} onMouseLeave={() => setHl(null)}>
                                <span className="check-tag">{c.level === "risk" ? "RISK" : c.level === "warn" ? "CHECK" : t("tagNote")} · {t(KIND_LABEL[c.kind])}</span>
                                <span>{gloss(c.message[lang], lang, glossSeen)}</span>
                                {fix && (
                                  <button type="button" className="fix-btn" disabled={locked} onClick={() => void applyFix(fix.uid, fix.toItemId)} title={fix.reason[lang]}>
                                    ✨ {t("applyFix")} {fix.toName[lang]} ({fix.deltaLocal >= 0 ? "+" : ""}{money(fix.currency, fix.deltaLocal)})
                                  </button>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {!pending && st.compliance.length > 0 && (
                        <ZhihuSignals designId={design.id} issues={st.compliance} lang={lang} labels={Object.fromEntries(Object.entries(KIND_LABEL).map(([k, v]) => [k, t(v)]))} />
                      )}
                    </div>

                    {design.notes.length > 0 && (
                      <div className="green-card">
                        <span className="eyebrow">{t("zhihu")}</span>
                        {[...debates.values()].map((g, gi) => (
                          <div key={`deb-${gi}`} className="zh-debate">
                            <b className="small">{t("zhihuDebate")} · {g.decision}</b>
                            <div className="zh-debate-grid">
                              {[...g.pro, ...g.con].map((n, ni) => (
                                <a key={ni} className={`zh-note zh-side ${n.stance}`} href={n.url} target="_blank" rel="noreferrer">
                                  <span className={`chip ${n.stance === "pro" ? "ok" : "warn"}`}>{t(n.stance === "pro" ? "stancePro" : "stanceCon")}</span>
                                  <blockquote>「{n.quote}」</blockquote>
                                  <QuoteGloss text={n.quote} lang={lang} />
                                  <span className="zh-meta">
                                    @{n.author}
                                    {n.badge && <em className="zh-badge">{n.badge}</em>}
                                    {typeof n.votes === "number" && n.votes > 0 && <> · {n.votes} {t("zhihuVotes")}</>}
                                    {" "}· ✓ {t("verified")} ↗
                                  </span>
                                </a>
                              ))}
                            </div>
                          </div>
                        ))}
                        {plainNotes.map((n, i) => (
                          <a key={i} className="zh-note" href={n.url} target="_blank" rel="noreferrer">
                            <blockquote>「{n.quote}」</blockquote>
                            <QuoteGloss text={n.quote} lang={lang} />
                            <span className="zh-meta">
                              @{n.author}
                              {n.badge && <em className="zh-badge">{n.badge}</em>}
                              {typeof n.votes === "number" && n.votes > 0 && <> · {n.votes} {t("zhihuVotes")}</>}
                              {" "}· ✓ {t("verified")} ↗
                            </span>
                          </a>
                        ))}
                      </div>
                    )}

                    <HouseholdCard key={design.homeId} value={design.household} t={t} lang={lang} locked={locked} onSave={(household) => patch({ household })}
                      rooms={readyPlan?.rooms.filter((r) => r.kind === "bedroom" || r.kind === "other" || r.kind === "living").map((r) => ({ id: r.id, name: r.name[lang] }))} />
                    <AdvisoryCard lang={lang} t={t} />
                  </>
                )}

                {tab === "order" && (
                  design.placements.length > 0 && flow && market ? (
                    <>
                      <TimelineCard {...flow} />
                      <FreightQuoteCard {...flow} />
                      <PoolCard {...flow} />
                      {design.estateId && <GroupOrderCard designId={design.id} estateId={design.estateId} market={market} lang={lang} locked={locked} />}
                      <QuotesCard {...flow} />
                    </>
                  ) : (
                    <div className="soft-card"><p className="muted small">{t("orderTabEmpty")}</p></div>
                  )
                )}

                {tab === "tools" && (
                  <>
                    {readyPlan && market && !pending && <SetMatchCard st={st} market={market} lang={lang} t={t} locked={locked} onState={(s) => { setSt(s); void refreshHome(); }} patch={(body) => patch(body as DesignPatch)} />}
                    {readyPlan && market && !pending && <SimilarCard st={st} market={market} lang={lang} t={t} locked={locked} onState={(s) => { setSt(s); void refreshHome(); }} patch={(body) => patch(body as DesignPatch)} />}
                    {readyPlan && (
                      <div className="soft-card">
                        <button type="button" className="btn-pill ghost small" onClick={() => switchView("electrical")}>
                          {t("openRenoCheck")}
                        </button>
                      </div>
                    )}
                    {design.feedback && Object.values(design.feedback).some((f) => f.up + f.down > 0 || f.comments.length > 0) && (
                      <div className="soft-card">
                        <h3 className="serif">{t("familyFeedback")}</h3>
                        <p className="muted tiny">{t("feedbackHint")}</p>
                        {Object.entries(design.feedback).map(([itemId, fb]) => {
                          const it = catalog.get(itemId);
                          if (!it || (fb.up + fb.down === 0 && !fb.comments.length)) return null;
                          return (
                            <div key={itemId} className="fb-row">
                              <span className="swatch" style={{ background: it.color }} />
                              <span className="it-name">{it.name[lang]}</span>
                              <FeedbackWidget itemId={itemId} initial={fb} lang={lang} />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </>
            );
          })()}
          <p className="muted tiny">{t("sample")}</p>
        </aside>
      </div>
    </div>
  );
}
