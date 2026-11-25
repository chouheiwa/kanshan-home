"use client";

// 新增房屋：户型 → 位置和送货 → 第一个方案（可跳过），建好后直接进工作台。
import { useEffect, useMemo, useState } from "react";
import { tr } from "@/lib/home/electric/labels"; // Stage 11
import {
  ESTATE_FLOORPLANS,
  ESTATE_REGION_LABEL,
  searchEstateFloorplans,
  type EstateFloorplanEntry,
  type EstateRegion,
} from "@/lib/home/estateLibrary"; // Stage 11
import { MARKETS } from "@/lib/home/markets";
import { DEFAULT_ACCESS, type Floorplan, type Household, type ImportedFloorplan, type Units } from "@/lib/home/types";
import { STARTER_STYLES, type Occupants } from "@/lib/home/starter";
import { defaultUnits, fmtArea, inputOf, inputRange, inputUnit, metresFrom } from "@/lib/home/units";
import { FloorplanImport } from "./PlanTools";
import { HouseholdFields } from "./Household";
import { NorthArrow } from "./NorthArrow";
import { Kanshan } from "./Kanshan";
import { SegmentedTabs } from "./PanelPrimitives"; // Stage 11
import { BRIEF_KEY, Brand, Icon, LangSwitch, PlanOutlineSvg, count, toOutline, useLang } from "./ui";

// Stage 11: Searchable Estate Floorplan Library UI labels (4 languages)
const EL = {
  tabLibrary: tr("Estate Floorplan Library", "小区户型库", "屋苑戶型庫", "物件間取りライブラリ"),
  tabQuick: tr("Upload / Quick Samples", "上传图纸 / 快捷样板", "上傳圖紙 / 快捷樣板", "図面アップロード・サンプル"),
  searchPh: tr("Search estate, city, keyword (e.g. 143, BTO, Tokyo, Loft)…", "搜索小区、城市或关键词（如：143、横厅、万科、BTO、Loft、东京）…", "搜尋屋苑、城市或關鍵字（如：143、橫廳、太古城、BTO、Loft）…", "物件名・都市・キーワード検索（例：143, BTO, 2LDK, Loft）…"),
  allBeds: tr("Any BR", "不限房型", "不限房型", "間取り不問"),
  bedN: tr("BR", "房", "房", "寝室"),
  bed4p: tr("4BR+", "4房+", "4房+", "4寝室+"),
  areaAll: tr("Any area", "不限面积", "不限面積", "面積不問"),
  areaS: tr("< 75 m²", "75㎡ 以下", "75㎡ 以下", "75㎡ 未満"),
  areaM: tr("75–110 m²", "75–110㎡", "75–110㎡", "75〜110㎡"),
  areaL: tr("110–140 m²", "110–140㎡", "110–140㎡", "110〜140㎡"),
  areaXL: tr("140 m²+", "140㎡ 以上", "140㎡ 以上", "140㎡ 以上"),
  matchCount: tr("layouts matched", "套匹配户型", "套匹配戶型", "件の間取りが一致"),
  noMatches: tr("No estate floorplans matched your filters. Try clearing the keyword or switching region.", "没有找到匹配的小区户型，试试清空关键词或切换区域筛选。", "沒有找到匹配的屋苑戶型，試試清空關鍵字或切換區域篩選。", "条件に一致する間取りが見つかりません。キーワードや地域を緩めてお試しください。"),
  reset: tr("Reset filters", "重置筛选", "重設篩選", "条件をリセット"),
  selected: tr("Selected", "已选用", "已選用", "選択中"),
};

type PlanTab = "library" | "quick";
type AreaBand = "all" | "s" | "m" | "l" | "xl";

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
  // Stage 11: Searchable Estate Floorplan Library state
  const [planTab, setPlanTab] = useState<PlanTab>("library");
  const [libQuery, setLibQuery] = useState("");
  const [libRegion, setLibRegion] = useState<EstateRegion | "ALL">("ALL");
  const [libBeds, setLibBeds] = useState<number | "all" | "4+">("all");
  const [libArea, setLibArea] = useState<AreaBand>("all");

  const filteredEstatePlans = useMemo(() => {
    const areaRange =
      libArea === "s"
        ? { maxAreaM2: 74 }
        : libArea === "m"
          ? { minAreaM2: 75, maxAreaM2: 110 }
          : libArea === "l"
            ? { minAreaM2: 111, maxAreaM2: 140 }
            : libArea === "xl"
              ? { minAreaM2: 141 }
              : {};
    return searchEstateFloorplans({
      query: libQuery,
      region: libRegion,
      bedrooms: libBeds,
      ...areaRange,
    });
  }, [libQuery, libRegion, libBeds, libArea]);

  function pickLibraryEntry(entry: EstateFloorplanEntry) {
    setEstateId(null);
    setChoice({ kind: "sample", id: entry.id });
    setPreview(entry.floorplan);
    setProject(entry.estateName[lang]);
    if (MARKETS.some((m) => m.code === entry.market)) setMarket(entry.market);
  }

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
            {/* Stage 11: Searchable Estate Floorplan Library ("小区户型库") vs Upload/Quick Samples */}
            <SegmentedTabs
              value={planTab}
              onChange={setPlanTab}
              ariaLabel={t("stepPlan")}
              compact
              items={[
                { id: "library", label: EL.tabLibrary[lang], badge: ESTATE_FLOORPLANS.length, testId: "newhome-tab-library" },
                { id: "quick", label: EL.tabQuick[lang], testId: "newhome-tab-quick" },
              ]}
            />

            {planTab === "library" ? (
              <div className="estate-lib" data-testid="estate-floorplan-library">
                <div className="estate-lib-search">
                  <input
                    type="search"
                    value={libQuery}
                    placeholder={EL.searchPh[lang]}
                    aria-label={EL.tabLibrary[lang]}
                    data-testid="estate-lib-search-input"
                    onChange={(e) => setLibQuery(e.target.value)}
                  />
                  <select
                    value={libArea}
                    aria-label={EL.areaAll[lang]}
                    data-testid="estate-lib-area-select"
                    onChange={(e) => setLibArea(e.target.value as AreaBand)}
                  >
                    <option value="all">{EL.areaAll[lang]}</option>
                    <option value="s">{EL.areaS[lang]}</option>
                    <option value="m">{EL.areaM[lang]}</option>
                    <option value="l">{EL.areaL[lang]}</option>
                    <option value="xl">{EL.areaXL[lang]}</option>
                  </select>
                </div>

                <div className="estate-lib-filters">
                  <div className="chip-row" role="group" aria-label="region">
                    {(["ALL", "SG", "CN", "HK", "JP", "AU", "US"] as const).map((reg) => (
                      <button
                        key={reg}
                        type="button"
                        className={`chip-btn${libRegion === reg ? " active" : ""}`}
                        aria-pressed={libRegion === reg}
                        data-testid={`estate-region-${reg}`}
                        onClick={() => setLibRegion(reg)}
                      >
                        {ESTATE_REGION_LABEL[reg][lang]}
                      </button>
                    ))}
                  </div>
                  <div className="chip-row" role="group" aria-label="bedrooms">
                    {(["all", 2, 3, "4+"] as const).map((b) => (
                      <button
                        key={String(b)}
                        type="button"
                        className={`chip-btn${libBeds === b ? " active" : ""}`}
                        aria-pressed={libBeds === b}
                        data-testid={`estate-beds-${b}`}
                        onClick={() => setLibBeds(b)}
                      >
                        {b === "all" ? EL.allBeds[lang] : b === "4+" ? EL.bed4p[lang] : `${b}${EL.bedN[lang]}`}
                      </button>
                    ))}
                    <span className="muted tiny estate-lib-count" data-testid="estate-lib-count">
                      {filteredEstatePlans.length} {EL.matchCount[lang]}
                    </span>
                  </div>
                </div>

                {filteredEstatePlans.length === 0 ? (
                  <div className="estate-lib-empty">
                    <p className="muted small">{EL.noMatches[lang]}</p>
                    <button
                      type="button"
                      className="btn-pill ghost small"
                      onClick={() => { setLibQuery(""); setLibRegion("ALL"); setLibBeds("all"); setLibArea("all"); }}
                    >
                      {EL.reset[lang]}
                    </button>
                  </div>
                ) : (
                  <div className="sample-grid estate-lib-grid">
                    {filteredEstatePlans.map((entry) => {
                      const picked = choice.kind === "sample" && choice.id === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          className={`sample estate-lib-card${picked ? " picked" : ""}`}
                          aria-pressed={picked}
                          data-testid={`estate-card-${entry.id}`}
                          onClick={() => pickLibraryEntry(entry)}
                        >
                          <div className="row-between">
                            <span className="chip plain">{entry.region}</span>
                            <span className="muted tiny">{fmtArea(entry.areaM2, units)}</span>
                          </div>
                          <b>{entry.estateName[lang]}</b>
                          <small className="estate-lib-tag">{entry.layoutTag[lang]} · {entry.city[lang]}</small>
                          <small className="muted">{entry.highlights[lang]}</small>
                          {picked && <span className="chip ok estate-picked-badge">✓ {EL.selected[lang]}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <>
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
                  {samples.filter((s) => !s.id.startsWith("est-")).map((s) => (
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
              </>
            )}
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
