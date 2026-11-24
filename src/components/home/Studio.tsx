"use client";

// 房屋工作台：顶栏切房屋 / 切方案，左边对话，中间 3D / 平面 / 全景 / 效果图，右边到岸价和清单。
// 户型、水电、送货条件属于房屋，在「房屋资料」里改，会同步到这间屋的所有方案。
import { Component, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { T, starters } from "./i18n";
import type { Access } from "@/lib/home/types";
import { electricalPlan } from "@/lib/home/electric/plan";
import { CLASS_COLOUR } from "@/lib/home/electric/labels";
import { heatingPlan } from "@/lib/home/heating"; // Stage 2
import { plumbingPlan } from "@/lib/home/plumbing/plan";
import { PLUMB_COLOUR } from "@/lib/home/plumbing/labels";
import { FinishControls, FloorplanImport, UtilityEditor, WallReview } from "./PlanTools";
import type { MepSubTab } from "./ElectricalPanel";
import { ZhihuSignals } from "./ZhihuBits";
import { AccessCard, AdvisoryCard, ComparePlans, HomeVr } from "./StudioCards";
import { Bubble } from "./ChatBubble";
import { FeedbackWidget } from "./Feedback";
import { QuoteGloss } from "./QuoteGloss";
import { explainBudget } from "@/lib/home/budgetExplain";
import type { AgentEvent, Budget, CatalogItem, ChatArtifact, ComplianceIssue, Design, Finishes, Floorplan, ImportedFloorplan, Lang, Market, Placement, ToolTrace, UtilityPoint } from "@/lib/home/types";
import type { TilingSettings } from "@/lib/home/tiling/types";
import type { CabinetSettings } from "@/lib/home/cabinet/types"; // Stage 3
import type { CeilingWallSettings } from "@/lib/home/ceilingWall/types"; // Stage 5
import type { LightingSettings } from "@/lib/home/lighting/types"; // Stage 6
import type { OpeningsSettings } from "@/lib/home/openings/types"; // Stage 8
import type { LevelsSettings } from "@/lib/home/levels/types"; // Stage 8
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
const ElectricalPanel = dynamic(() => import("./ElectricalPanel").then((m) => m.ElectricalPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> });
const TilingPanel = dynamic(() => import("./TilingPanel").then((m) => m.TilingPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> });
const CabinetStudio = dynamic(() => import("./CabinetStudio").then((m) => m.CabinetStudio), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 3
const CeilingWallPanel = dynamic(() => import("./CeilingWallPanel").then((m) => m.CeilingWallPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 5
const LightingPanel = dynamic(() => import("./LightingPanel").then((m) => m.LightingPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 6
const ThemeSandboxPanel = dynamic(() => import("./ThemeSandboxPanel").then((m) => m.ThemeSandboxPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 7
const PanoramaTour = dynamic(() => import("./PanoramaTour").then((m) => m.PanoramaTour), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 7
const OpeningsLevelsPanel = dynamic(() => import("./OpeningsLevelsPanel").then((m) => m.OpeningsLevelsPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 8
const RenderPanel = dynamic(() => import("./RenderPanel").then((m) => m.RenderPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> });
const GroupOrderCard = dynamic(() => import("./GroupOrderCard").then((m) => m.GroupOrderCard), { ssr: false });

type State = { design: Design; budget: Budget; compliance: ComplianceIssue[] };
type FpSummary = { id: string; name: Record<Lang, string>; blurb: Record<Lang, string>; market?: string; area: number; bedrooms: number };
type Pending = { user: string; tools: ToolTrace[]; artifacts: ChatArtifact[]; rooms?: string[]; since: number; streamed?: string } | null;
type InspectorTab = "plan" | "check" | "order" | "tools";
type DesignPatch = { market?: string; lang?: string; floorplanId?: string; access?: Partial<Access>; finishes?: Finishes; tiling?: TilingSettings | null; cabinets?: CabinetSettings | null; ceilingWall?: CeilingWallSettings | null; lighting?: LightingSettings | null; themeMeta?: import("@/lib/home/themes/types").ThemeMetadata | null; openings?: OpeningsSettings | null; levels?: LevelsSettings | null; utilityPoints?: UtilityPoint[]; electric?: Record<string, unknown> | null; importedFloorplan?: ImportedFloorplan; expectedFloorplanRevision?: number; replacePlan?: boolean; title?: string; moveIn?: string | null; project?: string; orderStage?: { stage: string; done: boolean }; movePlacement?: { uid: string; x: number; z: number }; applyFix?: { uid: string; toItemId: string }; restore?: { placements: Placement[]; finishes?: Finishes }; gallery?: boolean; units?: Units; household?: Household; north?: number | null }; // Stage 3 + Stage 5–8
type View = "design" | "plan" | "themes" | "tiling" | "cabinets" | "ceiling_wall" | "lighting" | "openings" | "panorama" | "photo" | "walls" | "utilities" | "electrical" | "delivery"; // Stage 3 + Stage 5–8
type RenderInfo = { id: string; status: string; quality: string; roomId: string };

export type StudioInitialData = {
  missing?: boolean;
  fpList: FpSummary[];
  catalog: CatalogItem[];
  markets: Market[];
  home?: HomeSummary;
  state?: State;
  presetFloorplan?: Floorplan | null;
  renders?: RenderInfo[];
};

const PLAN_VIEWS = [["design", "view3d"], ["plan", "viewPlan"], ["themes", "viewThemes"], ["tiling", "viewTiling"], ["cabinets", "viewCabinets"], ["ceiling_wall", "viewCeilingWall"], ["lighting", "viewLighting"], ["openings", "viewOpenings"], ["panorama", "view360"], ["photo", "viewPhoto"]] as const; // Stage 3 + Stage 5–8
const HOME_VIEWS = [["walls", "homeWalls"], ["utilities", "tabUtilities"], ["electrical", "tabElectrical"], ["delivery", "homeDelivery"]] as const;
const isHomeView = (v: View) => v === "walls" || v === "utilities" || v === "electrical" || v === "delivery";
const ARTIFACT_LABEL = {
  design: "tab3d", walls: "tabWalls", panorama: "tabPanorama", "panorama-image": "renderPanorama", utilities: "tabUtilities", electrical: "tabElectrical", plumbing: "tabPlumbing", tiling: "tabTiling", heating: "tabHeating", cabinets: "tabCabinets", ceiling_wall: "tabCeilingWall", lighting: "tabLighting", themes: "tabThemes", openings: "tabOpenings", upload: "uploadPlan",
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

/** 独立聊天输入组件：打字只重渲染输入栏本身，不再触发整页 Studio、Scene3D 与右侧预算/合规重算 */
const ChatComposer = memo(function ChatComposer(props: {
  draftReset: { text: string; seq: number };
  readyPlan: Floorplan | null;
  scoped: string[];
  setScope: React.Dispatch<React.SetStateAction<string[]>>;
  lang: Lang;
  locked: boolean;
  pending: boolean;
  placeholder: string;
  scopeLabel: string;
  scopeHint: string;
  scopeAll: string;
  uploadLabel: string;
  stopLabel: string;
  sendLabel: string;
  onSend: (text: string) => void;
  onStop: () => void;
  onOpenImport: () => void;
}) {
  const [text, setText] = useState("");
  useEffect(() => {
    setText(props.draftReset.text);
  }, [props.draftReset]);
  const submit = () => {
    if (props.locked || !text.trim()) return;
    const msg = text;
    setText("");
    props.onSend(msg);
  };
  return (
    <form className="chat-input" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {props.readyPlan && (
        <div className="scope-bar" role="group" aria-label={props.scopeLabel} title={props.scopeHint}>
          <span className="muted tiny">{props.scopeLabel}</span>
          <button type="button" className="scope-chip" aria-pressed={!props.scoped.length} disabled={props.locked} onClick={() => props.setScope([])}>{props.scopeAll}</button>
          {props.readyPlan.rooms.map((r) => (
            <button key={r.id} type="button" className="scope-chip" aria-pressed={props.scoped.includes(r.id)} disabled={props.locked}
              onClick={() => props.setScope((cur) => {
                const next = cur.includes(r.id) ? cur.filter((x) => x !== r.id) : [...cur, r.id];
                return next.length >= props.readyPlan!.rooms.length ? [] : next;
              })}>
              {r.name[props.lang]}
            </button>
          ))}
        </div>
      )}
      <textarea
        aria-label={props.placeholder}
        maxLength={8000}
        value={text}
        rows={2}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={props.placeholder}
        disabled={props.locked}
      />
      <div className="chat-input-bar">
        <button className="icon-btn" type="button" disabled={props.locked} onClick={props.onOpenImport} aria-label={props.uploadLabel} title={props.uploadLabel}><Icon name="plus" /></button>
        {props.pending ? (
          <button className="btn-pill ghost small stop-btn" type="button" onClick={props.onStop}>
            ■ {props.stopLabel}
          </button>
        ) : (
          <button className="send-btn" disabled={props.locked || !text.trim()} aria-label={props.sendLabel}><Icon name="send" /></button>
        )}
      </div>
    </form>
  );
});

export default function Studio({ homeId, initial }: { homeId: string; initial?: StudioInitialData }) {
  const [presetFloorplan, setPresetFloorplan] = useState<Floorplan | null>(() => initial?.presetFloorplan ?? null);
  const [catalog, setCatalog] = useState<Map<string, CatalogItem>>(() => new Map((initial?.catalog ?? []).map((x) => [x.id, x])));
  const [markets, setMarkets] = useState<Market[]>(() => initial?.markets ?? []);
  const [home, setHome] = useState<HomeSummary | null>(() => initial?.home ?? null);
  const [missing, setMissing] = useState(() => Boolean(initial?.missing));
  const [st, setSt] = useState<State | null>(() => initial?.state ?? null);
  const [fpList, setFpList] = useState<FpSummary[]>(() => initial?.fpList ?? []);
  const [view, setView] = useState<View>("design");
  const [panoramaRoom, setPanoramaRoom] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const stageRef = useRef<HTMLElement>(null);
  const [photoRoom, setPhotoRoom] = useState<string | null>(null);
  const [renders, setRenders] = useState<RenderInfo[]>(() => initial?.renders ?? []);
  const [draftReset, setDraftReset] = useState({ text: "", seq: 0 });
  const resetDraft = useCallback((text: string) => setDraftReset((d) => ({ text, seq: d.seq + 1 })), []);
  const openPlanAbort = useRef<AbortController | null>(null);
  const hydratedHomeRef = useRef<string | null>(initial ? homeId : null);
  const loadedFpIdRef = useRef<string | null>(
    initial?.presetFloorplan && initial.state && !initial.state.design.awaitingFloorplan && !initial.state.design.importedFloorplan
      ? (initial.state.design.floorplanId ?? "")
      : null,
  );
  const rendersHydratedRef = useRef<string | null>(initial?.renders && initial.state ? initial.state.design.id : null);
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState("");
  const [hl, setHl] = useState<string | null>(null);
  const [scope, setScope] = useState<string[]>([]); // 这一轮只改哪些房间；空 = 全屋
  const [tab, setTab] = useState<InspectorTab>("plan");
  const [visitedTabs, setVisitedTabs] = useState<Set<InspectorTab>>(() => new Set(["plan"]));
  const selectTab = useCallback((next: InspectorTab) => {
    setTab(next);
    setVisitedTabs((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
  }, []);
  const [xray, setXray] = useState(false); // 3D 水电透视模式
  const [cutaway, setCutaway] = useState(false); // Stage 2: 低墙剖视 / 鸟瞰模式
  const [tour3d, setTour3d] = useState(false); // Stage 7: 720° hotspot tour (default) vs 3D WebGL panorama orbit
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
  // Stage 2: optional underfloor heating X-ray overlay
  const heatPlan = useMemo(() => {
    if (!xray || !readyPlan || !dMarket || !dElectric?.heating?.enabled) return null;
    return heatingPlan({ fp: readyPlan, market: dMarket, settings: dElectric.heating, utilityPoints: dUtilityPoints, shelterRoomId: dElectric.shelterRoomId });
  }, [xray, readyPlan, dMarket, dElectric, dUtilityPoints]);
  const mepPlans = useMemo(() => (elecPlan && plumbPlan ? { electrical: elecPlan, plumbing: plumbPlan, heating: heatPlan } : null), [elecPlan, plumbPlan, heatPlan]);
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
    openPlanAbort.current?.abort();
    const ctrl = new AbortController();
    openPlanAbort.current = ctrl;
    const res = await fetch(`/api/designs/${id}`, { signal: ctrl.signal });
    if (ctrl.signal.aborted) return;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const s: State = await res.json();
    if (ctrl.signal.aborted) return;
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
    resetDraft("");
    setScope([]);
    setTab("plan");
    setVisitedTabs(new Set(["plan"]));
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
    // SSR 已预加载首屏数据时直接水合，消除 3 级串行客户端瀑布流请求
    if (hydratedHomeRef.current === homeId && initial) {
      hydratedHomeRef.current = null;
      if (initial.missing) return;
      if (initial.home && initial.state) {
        const activeId = initial.state.design.id;
        const urlPlan = new URLSearchParams(location.search).get("plan");
        let savedPlan: string | null = null;
        try {
          savedPlan = localStorage.getItem(planKey(homeId));
        } catch {}
        if (!urlPlan && savedPlan && savedPlan !== activeId && initial.home.plans.some((p) => p.id === savedPlan)) {
          void openPlan(savedPlan, { brief: true }).catch((e) => setError(String(e)));
          return;
        }
        try {
          localStorage.setItem(planKey(homeId), activeId);
          rememberLang(initial.state.design.lang);
        } catch {}
        if (urlPlan !== activeId) {
          const url = new URL(location.href);
          url.searchParams.set("plan", activeId);
          history.replaceState(history.state, "", url);
        }
        let brief: string | null = null;
        try {
          brief = sessionStorage.getItem(BRIEF_KEY(activeId));
          sessionStorage.removeItem(BRIEF_KEY(activeId));
        } catch {}
        if (brief && !initial.state.design.messages.length) void send(brief, initial.state);
        return;
      }
      if (initial.home && !initial.home.plans.length) {
        (async () => {
          let l: Lang = "en";
          try {
            l = (localStorage.getItem("kanshan-lang") as Lang) || "en";
          } catch {}
          await fetch(`/api/homes/${homeId}/designs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang: l }) });
          const summary: HomeSummary = await fetch(`/api/homes/${homeId}`).then((r) => r.json());
          setHome(summary);
          const id = [...summary.plans].sort((a, b) => b.updatedAt - a.updatedAt)[0].id;
          await openPlan(id, { brief: true });
        })().catch((e) => setError(String(e)));
        return;
      }
    }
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

  // 方案用哪套户型，就加载哪套（已由 SSR 或上次加载缓存的相同 fpId 跳过重复请求）
  const fpId = st && !st.design.awaitingFloorplan && !st.design.importedFloorplan ? st.design.floorplanId ?? "" : null;
  useEffect(() => {
    if (fpId === null) return;
    if (loadedFpIdRef.current === fpId && presetFloorplan) return;
    const controller = new AbortController();
    fetch(`/api/floorplan?id=${encodeURIComponent(fpId)}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((fpData) => {
        loadedFpIdRef.current = fpId;
        setPresetFloorplan(fpData);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(String(e));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fpId]);

  // 已经出过的效果图（显示在舞台下面）
  const designId = st?.design.id;
  useEffect(() => {
    if (!designId || view === "photo") return;
    if (rendersHydratedRef.current === designId) {
      rendersHydratedRef.current = null;
      return;
    }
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
    if (artifact.kind === "heating") { // Stage 2
      setPhotoRoom(null);
      setMepTab("heating");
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
    let queuedExport: ChatArtifact | undefined;
    const rooms = base ? [] : scope;
    const controller = new AbortController();
    chatAbort.current = controller;
    setError("");
    setPending({ user: text, tools: [], artifacts: [], rooms, since: Date.now() });
    // SSE 流式吐字按 60ms 批量合帧刷新，避免每个 token 触发整页 React 重渲染造成卡顿
    let deltaBuf = "";
    let deltaTimer: ReturnType<typeof setTimeout> | null = null;
    const flushDelta = () => {
      if (deltaTimer) {
        clearTimeout(deltaTimer);
        deltaTimer = null;
      }
      if (!deltaBuf) return;
      const chunk = deltaBuf;
      deltaBuf = "";
      setPending((p) => (p ? { ...p, streamed: (p.streamed ?? "") + chunk } : p));
    };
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
          if (e.type === "delta") {
            deltaBuf += e.content;
            if (!deltaTimer) deltaTimer = setTimeout(flushDelta, 60);
            continue;
          }
          flushDelta();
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
      flushDelta();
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
      flushDelta();
      if (controller.signal.aborted) {
        setError(t("chatStopped"));
      } else {
        setError((e as Error).message);
      }
      if (!base) resetDraft(text);
      await refresh(current.design.id).catch(() => {});
      setPending(null);
    } finally {
      if (deltaTimer) clearTimeout(deltaTimer);
      if (chatAbort.current === controller) chatAbort.current = null;
    }
  }

  const isDemoReadOnly = !!home?.isDemo;
  const locked = !!pending || saving || isDemoReadOnly;
  const sendRef = useRef(send);
  sendRef.current = send;
  const moveItemRef = useRef(moveItem);
  moveItemRef.current = moveItem;
  const handleSendText = useCallback((msg: string) => { void sendRef.current(msg); }, []);
  const handleStopChat = useCallback(() => { chatAbort.current?.abort(); }, []);
  const handleOpenImport = useCallback(() => { setImportOpen(true); }, []);
  const handleSceneMove = useCallback((uid: string, x: number, z: number) => { void moveItemRef.current(uid, x, z); }, []);

  const cur = useMemo(
    () => (market ? { code: market.currency, perCny: market.perCny } : { code: st?.budget.currency ?? "SGD", perCny: 1 }),
    [market, st?.budget.currency],
  );
  const scoped = useMemo(
    () => (readyPlan ? scope.filter((id) => readyPlan.rooms.some((r) => r.id === id)) : []),
    [readyPlan, scope],
  );
  const budgetRows = useMemo(
    () => (st && market ? explainBudget(st.budget, market, lang) : []),
    [st, market, lang],
  );
  const fixes = useMemo(
    () => (st ? suggestFixes(st.design, st.compliance) : {}),
    [st],
  );
  const { debates, plainNotes } = useMemo(() => {
    const map = new Map<string, { decision: string; pro: Design["notes"]; con: Design["notes"] }>();
    const plain: Design["notes"] = [];
    for (const n of st?.design.notes ?? []) {
      if (n.stance) {
        const k = n.decision || n.query;
        const g = map.get(k) ?? { decision: k, pro: [], con: [] };
        (n.stance === "pro" ? g.pro : g.con).push(n);
        map.set(k, g);
      } else {
        plain.push(n);
      }
    }
    return { debates: map, plainNotes: plain };
  }, [st?.design.notes]);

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
  const fmt = (cny: number) => money(cur.code, cny * cur.perCny);
  const defaultRoom = readyPlan ? readyPlan.rooms.find((room) => room.kind === "living") ?? readyPlan.rooms[0] : null;
  const activeRoom = readyPlan ? readyPlan.rooms.find((room) => room.id === panoramaRoom) ?? defaultRoom : null;
  const check = checkLabel(st.compliance.filter((c) => c.level === "risk").length, st.compliance.filter((c) => c.level === "warn").length, lang, t);
  const units = unitsOf(design);
  const homeMeta = [market?.name[lang], home.outline ? fmtArea(home.outline.area, units) : null].filter(Boolean).join(" · ");
  const roomName = (id: string) => readyPlan?.rooms.find((r) => r.id === id)?.name[lang] ?? id;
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
          <ChatComposer
            draftReset={draftReset}
            readyPlan={readyPlan}
            scoped={scoped}
            setScope={setScope}
            lang={lang}
            locked={locked}
            pending={!!pending}
            placeholder={scoped.length ? t("scopePlaceholder").replace("{rooms}", scoped.map(roomName).join(lang === "en" ? ", " : "、")) : t("placeholder")}
            scopeLabel={t("scopeLabel")}
            scopeHint={t("scopeHint")}
            scopeAll={t("scopeAll")}
            uploadLabel={t("uploadPlan")}
            stopLabel={t("stop")}
            sendLabel={t("send")}
            onSend={handleSendText}
            onStop={handleStopChat}
            onOpenImport={handleOpenImport}
          />
        </section>

        <section className="stage-col" ref={stageRef} aria-label={homeView ? t("homeInfo") : activeTitle}>
          <div className="stage-card">
            <div className="stage-top-bar">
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
                  {/* Stage 2: Low-Wall Cutaway / Dollhouse toggle */}
                  {view === "design" && (
                    <button type="button" className={`xray-btn${cutaway ? " on" : ""}`} aria-pressed={cutaway} onClick={() => setCutaway((v) => !v)}>
                      ◫ {cutaway ? t("cutawayViewOn") : t("cutawayView")}
                    </button>
                  )}
                  {undoN > 0 && <button type="button" className="undo-btn" disabled={locked} onClick={() => void undo()}>↩ {t("undo")}</button>}
                </span>
              )}
            </div>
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
                  {heatPlan?.enabled && <span><i style={{ background: "#ea580c" }} />{t("mepHeating")}</span>}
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
                <button type="button" aria-pressed={!tour3d} onClick={() => setTour3d(false)}>{t("tourHotspotMode")}</button>
                <button type="button" aria-pressed={tour3d} onClick={() => setTour3d(true)}>{t("tour3dMode")}</button>
                {tour3d && (
                  <select aria-label={t("room")} value={activeRoom.id} onChange={(e) => setPanoramaRoom(e.target.value)}>{readyPlan.rooms.map((r) => <option key={r.id} value={r.id}>{r.name[lang]}</option>)}</select>
                )}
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
              {/* Stage 7: Multi-Room 720° Interactive Hotspot Panorama Tour */}
              {readyPlan && view === "panorama" && !tour3d && !photoRoom && (
                <div className="stage-pano-wrap">
                  <PanoramaTour
                    fp={readyPlan}
                    placements={design.placements}
                    catalog={catalog}
                    finishes={design.finishes}
                    tiling={design.tiling}
                    themeMeta={design.themeMeta}
                    lang={lang}
                    units={units}
                    northDeg={design.north}
                    initialRoomId={activeRoom?.id}
                    onRoomChange={setPanoramaRoom}
                  />
                </div>
              )}
              {readyPlan && (view === "design" || view === "plan" || (view === "panorama" && tour3d)) && (
                <SceneBoundary key={`${design.id}/${design.floorplanRevision ?? 0}/${view === "panorama" ? "pano" : "3d"}`} fallback={
                  <div className="scene-loading scene-unavailable">
                    <p>{t("sceneUnavailable")}</p>
                    <button type="button" className="btn-pill ghost" onClick={() => switchView("walls")}>{t("tabWalls")}</button>
                  </div>
                }>
                  <Scene3D floorplan={readyPlan} placements={design.placements} catalog={catalog} lang={lang} currency={cur} highlight={hl}
                    top={view === "plan"} cutaway={cutaway && view === "design"} finishes={design.finishes} tiling={design.tiling} cabinets={design.cabinets}
                    ceilingWall={design.ceilingWall} lighting={design.lighting} openings={design.openings} levels={design.levels}
                    market={design.market} north={design.north} household={design.household}
                    panoramaRoom={view === "panorama" ? activeRoom ?? undefined : undefined}
                    onMove={(view === "design" || view === "plan") && !locked ? handleSceneMove : undefined}
                    units={units} focusRooms={scoped} xray={xray && (view === "design" || view === "plan")} mep={mepPlans} ceilingH={design.ceilingWall?.ceilingHeightM ?? design.electric?.ceilingH} />
                </SceneBoundary>
              )}
              {/* Stage 7: One-Click Whole-Home Style Themes & Interactive Budget Slider Sandbox */}
              {readyPlan && view === "themes" && (
                <div className="home-panel">
                  <ThemeSandboxPanel
                    fp={readyPlan}
                    design={design}
                    lang={lang}
                    locked={locked}
                    onApply={async (nextDesign, summaryText) => {
                      const ok = await patch({
                        restore: { placements: nextDesign.placements, finishes: nextDesign.finishes },
                        finishes: nextDesign.finishes,
                        tiling: nextDesign.tiling,
                        ...(nextDesign.cabinets ? { cabinets: nextDesign.cabinets } : {}),
                        ...(nextDesign.ceilingWall ? { ceilingWall: nextDesign.ceilingWall } : {}),
                        ...(nextDesign.lighting ? { lighting: nextDesign.lighting } : {}),
                        ...(nextDesign.themeMeta ? { themeMeta: nextDesign.themeMeta } : {}),
                      });
                      if (ok) flashKanshan(summaryText, "ok");
                      return ok;
                    }}
                  />
                </div>
              )}
              {readyPlan && view === "tiling" && (
                <div className="home-panel">
                  <TilingPanel fp={readyPlan} design={design} lang={lang} catalog={catalog} locked={locked} onSave={(tiling) => patch({ tiling })} />
                </div>
              )}
              {/* Stage 3: C-end Custom Cabinet Studio */}
              {readyPlan && view === "cabinets" && (
                <div className="home-panel">
                  <CabinetStudio fp={readyPlan} design={design} lang={lang} locked={locked} onSave={(cabinets) => patch({ cabinets })} />
                </div>
              )}
              {/* Stage 5: C-end Ceiling & Feature Wall Builder */}
              {readyPlan && view === "ceiling_wall" && (
                <div className="home-panel">
                  <CeilingWallPanel fp={readyPlan} design={design} lang={lang} catalog={catalog} locked={locked} onSave={(ceilingWall) => patch({ ceilingWall })} />
                </div>
              )}
              {/* Stage 6: Lighting Simulation & Year-Round Sun Study */}
              {readyPlan && view === "lighting" && (
                <div className="home-panel">
                  <LightingPanel fp={readyPlan} design={design} catalog={catalog} lang={lang} locked={locked} onSave={(lighting) => patch({ lighting })} onOpenNorth={() => switchView("walls")} />
                </div>
              )}
              {/* Stage 8: Parametric Openings / Balcony Enclosure & Multi-Level / Staircase Studio */}
              {readyPlan && view === "openings" && (
                <div className="home-panel">
                  <OpeningsLevelsPanel fp={readyPlan} design={design} lang={lang} locked={locked} onSaveOpenings={(openings) => patch({ openings })} onSaveLevels={(levels) => patch({ levels })} />
                </div>
              )}
              {readyPlan && photoRoom && (view === "photo" || view === "panorama") && (
                <RenderPanel designId={design.id} version={JSON.stringify([design.placements, design.finishes, design.tiling, design.ceilingWall, design.lighting])} fp={readyPlan} roomId={readyPlan.rooms.find((room) => room.id === photoRoom)?.id ?? activeRoom!.id} setRoomId={setPhotoRoom} lang={lang} t={t} panorama={view === "panorama"} onClose={() => view === "photo" ? switchView("design") : setPhotoRoom(null)} />
              )}
              {view === "walls" && (
                <div className="home-panel">
                  <div className="home-panel-bar">
                    <button type="button" className="btn-pill primary" disabled={locked} onClick={() => setImportOpen(true)}><Icon name="upload" /> {readyPlan ? t("replacePlan") : t("uploadPlan")}</button>
                    {samplePicker}
                  </div>
                  {readyPlan ? (
                    <div className="plan-north-wrap">
                      <WallReview fp={readyPlan} lang={lang} units={units} placements={design.placements} catalog={catalog} northDeg={design.north} />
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
                <button type="button" className={`chip ${check.tone} chip-clickable`} onClick={() => selectTab("check")}>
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
              {budgetRows.map((row) => (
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
                    <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => selectTab(id)}>
                      <span>{label}</span>
                      {badge > 0 && <em className={`tab-badge ${tone}`}>{badge}</em>}
                    </button>
                  ))}
                </nav>

                {visitedTabs.has("plan") && (
                  <div className="inspector-panel" data-tab="plan" hidden={tab !== "plan"}>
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
                  </div>
                )}

                {visitedTabs.has("check") && (
                  <div className="inspector-panel" data-tab="check" hidden={tab !== "check"}>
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
                  </div>
                )}

                {visitedTabs.has("order") && (
                  <div className="inspector-panel" data-tab="order" hidden={tab !== "order"}>
                    {design.placements.length > 0 && flow && market ? (
                      <>
                        <TimelineCard {...flow} />
                        <FreightQuoteCard {...flow} />
                        <PoolCard {...flow} />
                        {design.estateId && <GroupOrderCard designId={design.id} estateId={design.estateId} market={market} lang={lang} locked={locked} />}
                        <QuotesCard {...flow} />
                      </>
                    ) : (
                      <div className="soft-card"><p className="muted small">{t("orderTabEmpty")}</p></div>
                    )}
                  </div>
                )}

                {visitedTabs.has("tools") && (
                  <div className="inspector-panel" data-tab="tools" hidden={tab !== "tools"}>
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
                  </div>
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
