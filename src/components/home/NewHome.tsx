"use client";

// 新增房屋：户型 → 位置和送货 → 第一个方案（可跳过），建好后直接进工作台。
import { useEffect, useState } from "react";
import { MARKETS } from "@/lib/home/markets";
import { DEFAULT_ACCESS, type Floorplan, type Household, type ImportedFloorplan, type Units } from "@/lib/home/types";
import { STARTER_STYLES, type Occupants } from "@/lib/home/starter";
import { defaultUnits, fmtArea, inputOf, inputRange, inputUnit, metresFrom } from "@/lib/home/units";
import { FloorplanImport } from "./PlanTools";
import { HouseholdFields } from "./Household";
import { NorthArrow } from "./NorthArrow";
import { Kanshan } from "./Kanshan";
import { BRIEF_KEY, Brand, Icon, LangSwitch, PlanOutlineSvg, count, toOutline, useLang } from "./ui";

type FpSummary = { id: string; name: Record<string, string>; market?: string; area: number; bedrooms: number };
type EstateSummary = { id: string; market: string; kind: string; name: Record<string, string>; town: Record<string, string>; keys: string; moveIn: string; households: number; layouts: { floorplanId: string; flatType: Record<string, string>; units: number }[] };
type Choice = { kind: "sample"; id: string } | { kind: "import"; plan: ImportedFloorplan } | { kind: "later" };

export default function NewHome() {
  const [lang, setLang, t] = useLang();
  const [samples, setSamples] = useState<FpSummary[]>([]);
  const [choice, setChoice] = useState<Choice>({ kind: "sample", id: "sg-hdb-4rm" });
  const [preview, setPreview] = useState<Floorplan | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [name, setName] = useState("");
  const [market, setMarket] = useState("SG");
  // 送货尺寸存米，输入框按单位显示
  const [access, setAccess] = useState({ doorW: DEFAULT_ACCESS.doorW, liftDoorW: DEFAULT_ACCESS.liftDoorW, liftDepth: DEFAULT_ACCESS.liftDepth });
  const [unitChoice, setUnitChoice] = useState<Units | null>(null);
  const units: Units = unitChoice ?? defaultUnits(market);
  const [household, setHousehold] = useState<Household>({});
  const [north, setNorth] = useState<number | undefined>();
  const [brief, setBrief] = useState("");
  const [moveIn, setMoveIn] = useState("");
  const [project, setProject] = useState("");
  const [estates, setEstates] = useState<EstateSummary[]>([]);
  const [estateId, setEstateId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [qsOn, setQsOn] = useState(false);
  const [qsOcc, setQsOcc] = useState<Occupants>("couple");
  const [qsStyle, setQsStyle] = useState("japandi");
  const [qsBudget, setQsBudget] = useState("");

  useEffect(() => {
    fetch("/api/estates").then((r) => r.json()).then((list: EstateSummary[]) => {
      setEstates(list);
      // 从同楼盘社群页「加入」过来：?estate=<id>
      const pre = new URLSearchParams(location.search).get("estate");
      const e = list.find((x) => x.id === pre);
      if (e) pickEstate(e, e.layouts[0].floorplanId);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetch("/api/floorplan?list=1").then((r) => r.json()).then((list: FpSummary[]) => setSamples(list)).catch((e) => setError(String(e)));
  }, []);

  useEffect(() => {
    if (choice.kind === "import") return setPreview(choice.plan);
    if (choice.kind === "later") return setPreview(null);
    const controller = new AbortController();
    fetch(`/api/floorplan?id=${encodeURIComponent(choice.id)}`, { signal: controller.signal }).then((r) => r.json()).then(setPreview).catch(() => {});
    return () => controller.abort();
  }, [choice]);

  function pickEstate(e: EstateSummary, floorplanId: string) {
    setEstateId(e.id);
    setChoice({ kind: "sample", id: floorplanId });
    setMarket(e.market);
    setProject(e.name.en);
    setMoveIn(e.moveIn);
  }

  function pickSample(s: FpSummary) {
    setEstateId(null);
    setChoice({ kind: "sample", id: s.id });
    if (s.market && MARKETS.some((m) => m.code === s.market)) setMarket(s.market);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/homes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(), market, lang,
          floorplanId: choice.kind === "sample" ? choice.id : null,
          importedFloorplan: choice.kind === "import" ? choice.plan : undefined,
          access, units, household, north,
          moveIn: moveIn || undefined, project: project.trim() || undefined,
          estateId: estateId && choice.kind === "sample" ? estateId : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      if (qsOn) {
        const sr = await fetch(`/api/homes/${data.home.id}/starter`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ style: qsStyle, occupants: qsOcc, budget: Number(qsBudget) || undefined, lang }),
        });
        const sj = await sr.json();
        if (sr.ok) {
          location.href = `/h/${data.home.id}?plan=${sj.design.id}`;
          return;
        }
      }
      try {
        if (brief.trim()) sessionStorage.setItem(BRIEF_KEY(data.design.id), brief.trim());
      } catch {}
      location.href = `/h/${data.home.id}?plan=${data.design.id}`;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const chips = t("styleChips").split("|");
  const doors = preview?.doors.length ?? 0;
  const bedrooms = preview?.rooms.filter((r) => r.kind === "bedroom").length ?? 0;

  return (
    <div className="page">
      {importOpen && (
        <FloorplanImport lang={lang} units={units} onClose={() => setImportOpen(false)} onSave={async (plan) => {
          setChoice({ kind: "import", plan });
          setImportOpen(false);
          return true;
        }} />
      )}
      <header className="site-head">
        <div className="site-brand">
          <Brand label={t("backHomes")} />
          <nav className="crumbs" aria-label="breadcrumb">
            <a href="/">{t("myHomes")}</a>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{t("addHome")}</span>
          </nav>
        </div>
        <div className="site-head-end">
          <LangSwitch lang={lang} onChange={setLang} />
        </div>
      </header>

      <main className="page-main new-home">
        <form className="new-home-form" onSubmit={submit}>
          <div>
            <h1 className="display">{t("newHomeTitle")}</h1>
            <p className="lead">{t("newHomeLead")}</p>
          </div>

          <section className="soft-card step" aria-labelledby="step1">
            <div className="step-head"><span className="step-no">1</span><h2 id="step1">{t("stepPlan")}</h2></div>
            {estates.length > 0 && (
              <div className="estate-pick">
                <b>{t("estateTitle")}</b>
                <small className="muted">{t("estateHint")}</small>
                <div className="sample-grid">
                  {estates.map((e) => (
                    <div key={e.id} className="sample estate-card" aria-current={estateId === e.id}>
                      <b>{e.name[lang]}</b>
                      <small>{[e.town[lang], e.kind, `${t("estateKeys")} ${e.keys}`, e.households ? `${e.households} ${t("estateHouseholds")}` : null].filter(Boolean).join(" · ")}</small>
                      <span className="chip-row">
                        {e.layouts.map((l) => (
                          <button key={l.floorplanId} type="button" className="chip-btn" aria-pressed={estateId === e.id && choice.kind === "sample" && choice.id === l.floorplanId} onClick={() => pickEstate(e, l.floorplanId)}>
                            {l.flatType[lang]}
                          </button>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
                {estateId && (
                  <button type="button" className="link-btn small" onClick={() => setEstateId(null)}>{t("estateNone")}</button>
                )}
              </div>
            )}
            <button type="button" className={`drop-zone ${choice.kind === "import" ? "done" : ""}`} onClick={() => { setEstateId(null); setImportOpen(true); }}>
              <span className="drop-icon"><Icon name="upload" size={26} /></span>
              <span>
                <b>{choice.kind === "import" ? `${t("imported")} · ${choice.plan.name[lang]}` : t("dropPlan")}</b>
                <small>{t("dropPlanHint")}</small>
              </span>
            </button>
            <div className="divider-label"><span>{t("orSample")}</span></div>
            <div className="sample-grid">
              {samples.map((s) => (
                <button key={s.id} type="button" className="sample" aria-pressed={!estateId && choice.kind === "sample" && choice.id === s.id} onClick={() => pickSample(s)}>
                  <b>{s.name[lang]}</b>
                  <small>{[s.market, fmtArea(s.area, units), s.bedrooms ? count(s.bedrooms, t("bedroomsN"), lang) : null].filter(Boolean).join(" · ")}</small>
                </button>
              ))}
              <button type="button" className="sample" aria-pressed={choice.kind === "later"} onClick={() => { setEstateId(null); setChoice({ kind: "later" }); }}>
                <b>{t("laterPlan")}</b>
                <small>{t("laterPlanHint")}</small>
              </button>
            </div>
          </section>

          <section className="soft-card step" aria-labelledby="step2">
            <div className="step-head"><span className="step-no">2</span><h2 id="step2">{t("stepPlace")}</h2></div>
            <div className="field-grid">
              <label className="field">
                <span>{t("homeName")}</span>
                <input value={name} maxLength={60} placeholder={t("homeNamePh")} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="field">
                <span>{t("shipTo")}</span>
                <select value={market} onChange={(e) => setMarket(e.target.value)}>
                  {MARKETS.map((m) => <option key={m.code} value={m.code}>{m.name[lang]} · {m.currency}</option>)}
                </select>
              </label>
              <label className="field">
                <span>{t("unitsLabel")}</span>
                <select value={units} onChange={(e) => setUnitChoice(e.target.value as Units)}>
                  <option value="metric">{t("unitsMetric")}</option>
                  <option value="imperial">{t("unitsImperial")}</option>
                </select>
              </label>
              <label className="field">
                <span>{t("moveIn")} <small className="muted">· {t("optional")}</small></span>
                <input type="date" value={moveIn} onChange={(e) => setMoveIn(e.target.value)} />
              </label>
              <label className="field">
                <span>{t("project")} <small className="muted">· {t("optional")}</small></span>
                <input value={project} maxLength={80} placeholder={t("projectPh")} onChange={(e) => setProject(e.target.value)} />
              </label>
            </div>
            <div className="measure-grid">
              {(["doorW", "liftDoorW", "liftDepth"] as const).map((k) => (
                <label key={k} className="measure">
                  <span>{t(k)}</span>
                  <span className="measure-value">
                    <input type="number" {...inputRange(units)} value={inputOf(access[k], units)} onChange={(e) => setAccess((a) => ({ ...a, [k]: metresFrom(Number(e.target.value), units) }))} />
                    <small>{inputUnit(units)}</small>
                  </span>
                </label>
              ))}
            </div>
            <p className="hint">{t("accessHint")}</p>
          </section>

          <section className="soft-card step" aria-labelledby="step3">
            <div className="step-head"><span className="step-no muted-no">3</span><h2 id="step3">{t("stepBrief")}</h2><span className="muted small">{t("optional")}</span></div>
            <button type="button" className="link-btn small" aria-pressed={qsOn} onClick={() => setQsOn(!qsOn)}>{t("quickStart")}</button>
            {qsOn ? (
              <div className="quick-start">
                <p className="muted small" style={{ margin: 0 }}>{t("quickStartHint")}</p>
                <div className="qs-row">
                  <span className="muted small">{t("whoLives")}</span>
                  {(["couple", "family", "solo"] as const).map((o) => (
                    <button key={o} type="button" className={`qs-opt${qsOcc === o ? " picked" : ""}`} aria-pressed={qsOcc === o} onClick={() => setQsOcc(o)}>
                      {t(o === "couple" ? "occCouple" : o === "family" ? "occFamily" : "occSolo")}
                    </button>
                  ))}
                </div>
                <div>
                  <span className="muted small">{t("stylePick")}</span>
                  <div className="style-cards" style={{ marginTop: 6 }}>
                    {STARTER_STYLES.map((s) => (
                      <button key={s.id} type="button" className={`style-card${qsStyle === s.id ? " picked" : ""}`} aria-pressed={qsStyle === s.id} onClick={() => setQsStyle(s.id)}>
                        <span className="style-dots">{s.palette.map((c) => <i key={c} style={{ background: c }} />)}</span>
                        <b>{s.name[lang]}</b>
                        <small className="muted">{s.blurb[lang]}</small>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="qs-row">
                  <span className="muted small">{t("budgetTotal")}</span>
                  <input type="number" min={0} inputMode="decimal" value={qsBudget} onChange={(e) => setQsBudget(e.target.value)} placeholder={MARKETS.find((m) => m.code === market)?.currency} aria-label={t("budgetTotal")} />
                  <small className="muted">{MARKETS.find((m) => m.code === market)?.currency} · {t("optional")}</small>
                </div>
              </div>
            ) : (
              <>
                <label className="field">
                  <span>{t("briefLabel")}</span>
                  <textarea rows={2} maxLength={2000} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder={t("chatExampleStyle")} />
                </label>
                <div className="chip-row">
                  {chips.map((c) => (
                    <button key={c} type="button" className="chip-btn" onClick={() => setBrief((b) => (b.includes(c) ? b : `${b.trim()}${b.trim() ? lang === "en" ? ", " : "，" : ""}${c}`))}>{c}</button>
                  ))}
                </div>
              </>
            )}
            <div className="household-step">
              <b className="small">{t("household")}</b>
              <small className="muted">{t("householdHint")}</small>
              <HouseholdFields value={household} onChange={setHousehold} t={t} lang={lang} />
            </div>
          </section>

          {error && <p className="error" role="alert">{error}</p>}
          <div className="form-actions">
            <a className="btn-pill ghost large" href="/">{t("cancel")}</a>
            <button className="btn-pill primary large" disabled={busy}>
              {busy ? t("creatingHome") : t("createHome")} <Icon name="arrow" />
            </button>
          </div>
        </form>

        <aside className="new-home-side" aria-label={t("preview")}>
          <div className="dark-card plan-preview">
            <div className="row-between">
              <b className="serif">{t("preview")}</b>
              {preview && <span className="chip ok">{count(preview.rooms.length, t("roomsN"), lang)} · {fmtArea(toOutline(preview).area, units)}</span>}
            </div>
            <div className="plan-preview-canvas">
              {preview ? <PlanOutlineSvg outline={toOutline(preview)} label={preview.name[lang]} /> : <div className="preview-empty"><Kanshan mood="idle" size={96} /><p>{t("noPreview")}</p></div>}
              {preview && <NorthArrow deg={north} lang={lang} onChange={(d) => setNorth(d ?? undefined)} />}
            </div>
            {preview && (
              <div className="stat-tiles">
                <div><small>{t("statRooms")}</small><b>{preview.rooms.length}</b></div>
                <div><small>{t("statBedrooms")}</small><b>{bedrooms}</b></div>
                <div><small>{t("statDoors")}</small><b>{doors}</b></div>
              </div>
            )}
          </div>
          <div className="soft-card next-steps">
            <b className="serif">{t("afterCreate")}</b>
            <ol>
              <li>{t("afterCreate1")}</li>
              <li>{t("afterCreate2")}</li>
              <li>{t("afterCreate3")}</li>
            </ol>
          </div>
        </aside>
      </main>
    </div>
  );
}
