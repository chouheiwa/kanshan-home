"use client";

// Stage 7: C-end One-Click Whole-Home Style Themes & Interactive Budget Slider Sandbox Panel.
import { useEffect, useMemo, useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import {
  applyStyleTheme,
  BUDGET_TIERS,
  CEILING_STYLE_LABEL,
  compareStyleThemes,
  getBudgetSandboxBounds,
  LIGHTING_MOOD_LABEL,
  optimizeForBudget,
  STYLE_THEMES,
  type BudgetTier,
  type StyleThemeId,
} from "@/lib/home/themes";
import type { Design, Floorplan, I18n, Lang } from "@/lib/home/types";
import { PanelHeader } from "./PanelPrimitives";

export type ThemeSandboxPanelProps = {
  fp: Floorplan;
  design: Design;
  lang: Lang;
  locked: boolean;
  onApply: (nextDesign: Design, summaryText: string) => Promise<boolean> | void;
  onBlockedAction?: (actionLabel: string) => void;
};

const L = {
  themesHeading: tr(
    "One-Click Whole-Home Style Themes",
    "一键整屋风格换装",
    "一鍵整屋風格換裝",
    "ワンクリック全室スタイル切替",
  ),
  themesHint: tr(
    "Swap wall finishes, per-room tiling, custom cabinets, and furniture together with live cost comparison.",
    "一键联动替换墙面色彩、全屋铺砖、定制柜色板与家具风格，同屏实时对比整屋造价。",
    "一鍵聯動替換牆身色彩、全屋鋪磚、訂造櫃色板與傢俬風格，同屏即時對比整屋造價。",
    "壁仕上げ・タイル・造作収納・家具をまとめて切替え、総額を即比較します。",
  ),
  applyTheme: tr("Apply theme", "一键套用", "一鍵套用", "このスタイルを適用"),
  applied: tr("Applied ✓", "已应用 ✓", "已套用 ✓", "適用済み ✓"),
  hardDecor: tr("Hard-decor (excl. MEP)", "基装顶墙（不含水电）", "基裝頂牆（不含水電）", "内装下地（設備除く）"),
  mep: tr("MEP (Elec/Plumb/AC)", "水电暖通 MEP", "水電暖通 MEP", "水電・空調 MEP"),
  tiling: tr("Tiling", "瓷砖地板", "瓷磚地板", "タイル床"),
  cabinets: tr("Cabinets", "定制柜", "訂造櫃", "造作収納"),
  furniture: tr("Furniture", "家具到岸", "傢俬到岸", "家具"),
  includeCabinets: tr(
    "Include auto-suggested custom cabinets",
    "同时生成并联动定制柜",
    "同時生成並聯動訂造櫃",
    "造作収納も自動生成して連動",
  ),
  sandboxHeading: tr(
    "Interactive Budget Slider Sandbox",
    "预算滑块沙盘 · 自动调档",
    "預算滑塊沙盤 · 自動調檔",
    "予算スライダー・サンドボックス",
  ),
  sandboxHint: tr(
    "Drag your target budget or tap Economy / Standard / Premium to auto-balance tiles, cabinets & furniture with transparent trade-offs.",
    "拖动目标总预算或点选经济/标准/品质档位，自动平衡瓷砖规格、定制柜板材五金与家具版本，并逐项说明取舍。",
    "拖動目標總預算或點選經濟/標準/品質檔位，自動平衡瓷磚規格、訂造櫃板材五金與傢俬版本，並逐項說明取捨。",
    "目標予算をドラッグすると、タイル・収納・家具のグレードを自動調整し、トレードオフを明示します。",
  ),
  economy: tr("Economy", "经济实用", "經濟實用", "エコノミー"),
  standard: tr("Standard", "均衡标准", "均衡標準", "スタンダード"),
  premium: tr("Premium", "品质升级", "品質升級", "プレミアム"),
  targetBudget: tr("Target whole-home budget", "目标整屋预算", "目標整屋預算", "目標総額"),
  optimizedTotal: tr("Optimized plan", "沙盘匹配总价", "沙盤匹配總價", "最適化後"),
  withinTarget: tr("Within target ✓", "已控在预算内 ✓", "已控喺預算內 ✓", "予算内 ✓"),
  atFloor: tr("At lowest feasible floor", "已达最低经济底线", "已達最低經濟底線", "最低構成ライン"),
  tradeoffs: tr("What changed & why", "自动调档取舍明细", "自動調檔取捨明細", "調整内容とトレードオフ"),
  applyBudget: tr("Apply sandbox plan", "采用这套预算方案", "採用呢套預算方案", "この予算プランを適用"),
  saving: tr("Applying…", "正在应用…", "正在套用…", "適用中…"),
  swapsNote: tr("furniture swaps", "件家具联动换装", "件傢俬聯動換裝", "点の家具を入替"),
} satisfies Record<string, I18n>;

const TIER_LABEL: Record<BudgetTier, keyof typeof L> = {
  economy: "economy",
  standard: "standard",
  premium: "premium",
};

const CAT_LABEL: Record<"tiling" | "cabinets" | "furniture" | "hard_decor", keyof typeof L> = {
  hard_decor: "hardDecor",
  tiling: "tiling",
  cabinets: "cabinets",
  furniture: "furniture",
};

export function ThemeSandboxPanel({ fp, design, lang, locked, onApply, onBlockedAction }: ThemeSandboxPanelProps) {
  const [ensureCabinets, setEnsureCabinets] = useState(false);
  const [activeThemeId, setActiveThemeId] = useState<StyleThemeId | undefined>(design.themeMeta?.themeId);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setActiveThemeId(design.themeMeta?.themeId);
  }, [design.themeMeta?.themeId]);

  const comparison = useMemo(
    () => compareStyleThemes(design, { ensureCabinets, fp }),
    [design, ensureCabinets, fp],
  );
  const bounds = useMemo(() => getBudgetSandboxBounds(design, design.market, fp), [design, fp]);

  const [sliderVal, setSliderVal] = useState<number>(() => Math.round(bounds.standardLocal));
  useEffect(() => {
    setSliderVal((cur) => {
      if (cur < bounds.minLocal || cur > bounds.maxLocal) return Math.round(bounds.standardLocal);
      return cur;
    });
  }, [bounds.minLocal, bounds.maxLocal, bounds.standardLocal]);

  const sandbox = useMemo(
    () => optimizeForBudget(design, sliderVal, design.market, fp),
    [design, sliderVal, fp],
  );

  const cur = bounds.currency;
  const fmtMoney = (v: number) => `${cur} ${Math.round(v).toLocaleString("en")}`;

  async function handleApplyTheme(themeId: StyleThemeId) {
    if (busy) return;
    if (locked) {
      onBlockedAction?.(L.applyTheme[lang]);
      return;
    }
    setBusy(true);
    try {
      const res = applyStyleTheme(design, themeId, { ensureCabinets, includeComparison: false, fp });
      const ok = await onApply(res.design, res.explain[0][lang]);
      if (ok !== false) setActiveThemeId(themeId);
    } finally {
      setBusy(false);
    }
  }

  async function handleApplySandbox() {
    if (busy) return;
    if (locked) {
      onBlockedAction?.(L.applyBudget[lang]);
      return;
    }
    setBusy(true);
    try {
      await onApply(sandbox.design, sandbox.explain[0][lang]);
    } finally {
      setBusy(false);
    }
  }

  const totalBar = Math.max(1, sandbox.breakdown.totalLocal);
  const segHard = (sandbox.breakdown.hardDecorLocal / totalBar) * 100;
  const segMep = (sandbox.breakdown.mepLocal / totalBar) * 100;
  const segTile = (sandbox.breakdown.tilingLocal / totalBar) * 100;
  const segCab = (sandbox.breakdown.cabinetsLocal / totalBar) * 100;
  const segFurn = (sandbox.breakdown.furnitureLocal / totalBar) * 100;

  return (
    <div className="theme-sandbox" data-testid="theme-sandbox-panel">
      {/* Section 1: 5 Curated Style Themes */}
      <section className="soft-card theme-section">
        <PanelHeader
          title={L.themesHeading[lang]}
          subtitle={L.themesHint[lang]}
          lang={lang}
          actions={
            !design.cabinets?.items?.length ? (
              <label className="theme-check small">
                <input
                  type="checkbox"
                  checked={ensureCabinets}
                  disabled={locked}
                  onChange={(e) => setEnsureCabinets(e.target.checked)}
                />
                <span>{L.includeCabinets[lang]}</span>
              </label>
            ) : undefined
          }
        />

        <div className="theme-grid">
          {STYLE_THEMES.map((preset) => {
            const cmp = comparison.find((c) => c.themeId === preset.id)!;
            const isCurrent = activeThemeId === preset.id;
            const delta = cmp.deltaVsCurrentLocal;
            return (
              <article
                key={preset.id}
                className={`theme-card${isCurrent ? " active" : ""}`}
                data-testid={`theme-card-${preset.id}`}
              >
                <div className="theme-swatches" aria-hidden="true">
                  {preset.palette.map((hex, i) => (
                    <span key={i} style={{ background: hex }} />
                  ))}
                </div>
                <div className="theme-card-head">
                  <b>{preset.name[lang]}</b>
                  <span className={`chip ${delta <= 0 ? "ok" : "plain"}`}>
                    {delta >= 0 ? "+" : "-"}
                    {fmtMoney(Math.abs(delta))}
                  </span>
                </div>
                <p className="muted tiny theme-tagline">{preset.tagline[lang]}</p>
                <div className="theme-meta-tags">
                  <span className="chip plain">{CEILING_STYLE_LABEL[preset.ceilingStyle][lang]}</span>
                  <span className="chip plain">{LIGHTING_MOOD_LABEL[preset.lightingMood][lang]}</span>
                </div>
                <div className="theme-cost-row">
                  <strong className="theme-total">{fmtMoney(cmp.cost.totalLocal)}</strong>
                  <span className="muted tiny">
                    {cmp.swappedFurnitureCount} {L.swapsNote[lang]}
                  </span>
                </div>
                <div className="theme-mini-breakdown tiny muted">
                  <span>{L.hardDecor[lang]} {Math.round(cmp.cost.hardDecorLocal).toLocaleString("en")}</span>
                  <span>{L.mep[lang]} {Math.round(cmp.cost.mepLocal).toLocaleString("en")}</span>
                  <span>{L.tiling[lang]} {Math.round(cmp.cost.tilingLocal).toLocaleString("en")}</span>
                  {cmp.cost.cabinetsLocal > 0 && (
                    <span>{L.cabinets[lang]} {Math.round(cmp.cost.cabinetsLocal).toLocaleString("en")}</span>
                  )}
                  <span>{L.furniture[lang]} {Math.round(cmp.cost.furnitureLocal).toLocaleString("en")}</span>
                </div>
                <button
                  type="button"
                  className={`btn-pill small ${isCurrent ? "ghost" : "primary"}`}
                  disabled={busy || (locked && !onBlockedAction)}
                  onClick={() => void handleApplyTheme(preset.id)}
                  data-testid={`apply-theme-${preset.id}`}
                >
                  {busy ? L.saving[lang] : isCurrent ? L.applied[lang] : L.applyTheme[lang]}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      {/* Section 2: Interactive Budget Slider Sandbox */}
      <section className="soft-card sandbox-section">
        <div className="row-between">
          <div>
            <h3 className="serif">{L.sandboxHeading[lang]}</h3>
            <p className="muted small" style={{ margin: "2px 0 0" }}>{L.sandboxHint[lang]}</p>
          </div>
          <div className="sandbox-tiers" role="group" aria-label={L.sandboxHeading[lang]}>
            {BUDGET_TIERS.map((tier) => {
              const tierVal =
                tier === "economy"
                  ? bounds.economyLocal
                  : tier === "standard"
                    ? bounds.standardLocal
                    : bounds.premiumLocal;
              return (
                <button
                  key={tier}
                  type="button"
                  className={`btn-pill small ${sandbox.tier === tier ? "primary" : "ghost"}`}
                  disabled={locked}
                  onClick={() => setSliderVal(Math.round(tierVal))}
                  data-testid={`sandbox-tier-${tier}`}
                >
                  {L[TIER_LABEL[tier]][lang]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="sandbox-slider-box">
          <div className="row-between">
            <label htmlFor="budget-sandbox-slider" className="small muted">
              {L.targetBudget[lang]}: <b style={{ color: "var(--ink)" }}>{fmtMoney(sliderVal)}</b>
            </label>
            <div className="sandbox-summary-badge">
              <span className="small">
                {L.optimizedTotal[lang]}: <b>{fmtMoney(sandbox.optimizedTotalLocal)}</b>
              </span>
              <span className={`chip ${sandbox.reachedTarget ? "ok" : "warn"}`}>
                {sandbox.reachedTarget ? L.withinTarget[lang] : L.atFloor[lang]}
              </span>
            </div>
          </div>

          <input
            id="budget-sandbox-slider"
            type="range"
            className="sandbox-range"
            disabled={locked}
            min={Math.floor(bounds.minLocal)}
            max={Math.max(Math.floor(bounds.minLocal) + 100, Math.ceil(bounds.maxLocal))}
            step={Math.max(50, Math.round((bounds.maxLocal - bounds.minLocal) / 40))}
            value={sliderVal}
            onChange={(e) => setSliderVal(Number(e.target.value))}
            data-testid="budget-sandbox-slider"
          />
          <div className="row-between tiny muted">
            <span>{L.economy[lang]} · {fmtMoney(bounds.minLocal)}</span>
            <span>{L.standard[lang]} · {fmtMoney(bounds.standardLocal)}</span>
            <span>{L.premium[lang]} · {fmtMoney(bounds.maxLocal)}</span>
          </div>

          {/* 5-bucket stacked bar (Hard-decor + MEP + Tiling + Cabinets + Furniture) */}
          <div className="sandbox-stack-bar" aria-hidden="true">
            <i style={{ width: `${segHard}%`, background: "#98a88d" }} title={L.hardDecor[lang]} />
            {segMep > 0 && <i style={{ width: `${segMep}%`, background: "#06B6D4" }} title={L.mep[lang]} />}
            <i style={{ width: `${segTile}%`, background: "#d4a96a" }} title={L.tiling[lang]} />
            {segCab > 0 && <i style={{ width: `${segCab}%`, background: "#6f8c7a" }} title={L.cabinets[lang]} />}
            <i style={{ width: `${segFurn}%`, background: "#5b5048" }} title={L.furniture[lang]} />
          </div>
          <div className="sandbox-legend tiny">
            <span><i style={{ background: "#98a88d" }} />{L.hardDecor[lang]}: {fmtMoney(sandbox.breakdown.hardDecorLocal)}</span>
            {sandbox.breakdown.mepLocal > 0 && (
              <span><i style={{ background: "#06B6D4" }} />{L.mep[lang]}: {fmtMoney(sandbox.breakdown.mepLocal)}</span>
            )}
            <span><i style={{ background: "#d4a96a" }} />{L.tiling[lang]}: {fmtMoney(sandbox.breakdown.tilingLocal)}</span>
            {sandbox.breakdown.cabinetsLocal > 0 && (
              <span><i style={{ background: "#6f8c7a" }} />{L.cabinets[lang]}: {fmtMoney(sandbox.breakdown.cabinetsLocal)}</span>
            )}
            <span><i style={{ background: "#5b5048" }} />{L.furniture[lang]}: {fmtMoney(sandbox.breakdown.furnitureLocal)}</span>
          </div>
        </div>

        <div className="sandbox-tradeoffs">
          <div className="row-between">
            <b className="small">{L.tradeoffs[lang]}</b>
            <button
              type="button"
              className="btn-pill primary small"
              disabled={busy || (locked && !onBlockedAction)}
              onClick={() => void handleApplySandbox()}
              data-testid="apply-budget-sandbox"
            >
              {busy ? L.saving[lang] : L.applyBudget[lang]}
            </button>
          </div>
          <ul>
            {sandbox.tradeoffs.map((item) => (
              <li key={item.category} className={`tradeoff-row ${item.action}`}>
                <span className={`chip ${item.action === "downgrade" ? "ok" : item.action === "upgrade" ? "warn" : "plain"}`}>
                  {L[CAT_LABEL[item.category]][lang]}
                </span>
                <div className="tradeoff-text">
                  <div className="small"><b>{item.afterLabel[lang]}</b></div>
                  <div className="muted tiny">{item.reason[lang]}</div>
                </div>
                <span className="tradeoff-delta small">
                  {item.deltaLocal === 0 ? "—" : `${item.deltaLocal > 0 ? "+" : "-"}${fmtMoney(Math.abs(item.deltaLocal))}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
