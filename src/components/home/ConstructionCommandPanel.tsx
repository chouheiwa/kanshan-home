"use client";

// Construction Command Center Panel (装修落地指挥台 · 四阶段全链路总控)
// Top 4-Stage Overview Strip (毛坯 / 硬装 / 软装 / 家具入场) + 4 compact tabs:
// 工期甘特 (12-stage Gantt + 3D linking + Stage 4 supply-chain bridge) /
// 现场验收 (9-phase checklists.ts incl. soft decor & furniture unboxing + site photo archive) /
// 记账比价 (13-bucket whole-home ledger + real expenses + >10% change-order alert + multi-vendor comparison) /
// 辅材算量 (Interactive UI for all 14 indoor.ts calculators).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CALCULATOR_IDS,
  CALCULATOR_LABELS,
  runCalculator,
  type CalculatorId,
  type FastTilePattern,
  type RemodelTier,
} from "@/lib/home/calculators";
import { findItem } from "@/lib/home/catalog";
import type { RenoPhase } from "@/lib/home/checklists";
import { prepareRasterPlanUpload } from "@/lib/home/clientImage";
import {
  buildConstructionGantt,
  buildDemoConstructionState,
  buildSiteInspectionSummary,
  CHECK_STATUS_LABELS,
  generateInspectionReportHtml,
  nextStageStatus,
  sitePhotoUrl,
  STAGE_STATUS_LABELS,
} from "@/lib/home/constructionTracker";
import {
  CONSTRUCTION_STAGE_IDS,
  EXPENSE_CATEGORIES,
  MATERIAL_CATEGORIES,
  PAYMENT_KINDS,
  PROCUREMENT_STATUSES,
  type ConstructionCommandState,
  type ConstructionStageId,
  type ExpenseCategory,
  type ExpenseEntry,
  type InspectionCheckStatus,
  type MaterialCategory,
  type MaterialCompareItem,
  type PaymentKind,
  type ProcurementStatus,
  type SiteInspectionPhoto,
  type Stage3DLinkAction,
} from "@/lib/home/constructionTypes";
import {
  evaluateMaterialComparisons,
  EXPENSE_CATEGORY_LABELS,
  MATERIAL_CATEGORY_LABELS,
  PAYMENT_KIND_LABELS,
  PROCUREMENT_STATUS_LABELS,
  selectMaterialVendor,
  summarizeExpenseLedger,
} from "@/lib/home/expenseLedger";
import { RASTER_IMAGE_ACCEPT } from "@/lib/home/imageFormats";
import { tr } from "@/lib/home/electric/labels";
import {
  aggregateFourStageOverview,
  EXPENSE_CATEGORY_TO_PHASE,
  getRenovationPhaseMeta,
  INSPECTION_PHASE_TO_HOUSE_PHASE,
  type HouseStage,
} from "@/lib/home/renovationStages";
import { buildTimeline, timelineSummary } from "@/lib/home/timeline";
import { unitsOf } from "@/lib/home/units";
import type { Design, Floorplan, Lang, WallClue } from "@/lib/home/types";
import { SegmentedTabs } from "./PanelPrimitives";

export type ConstructionTab = "gantt" | "inspection" | "ledger" | "calculators";

type FactoryOrderBrief = {
  orderId: string;
  factoryName: string;
  stageLabel: string;
  stageIndex: number;
  totalStages: number;
  etaDays: number | null;
  itemCount: number;
};

type Props = {
  design: Design;
  fp: (Floorplan & { wallClues?: WallClue[] }) | null;
  lang: Lang;
  homeName?: string;
  readOnly: boolean;
  isDemoReadOnly: boolean;
  isGuest: boolean;
  activeStageId: ConstructionStageId | null;
  activeHouseStage?: HouseStage;
  budgetLeadDays?: number;
  initialTab?: ConstructionTab;
  onSelectHouseStage?: (stage: HouseStage) => void;
  onFocus3DStage: (action: Stage3DLinkAction) => void;
  onSaveConstruction: (next: ConstructionCommandState) => Promise<boolean>;
  onPhotoStateUpdated: (design: Design) => void;
  onBlockedWrite: (actionLabel: string) => void;
  onNotify: (msg: string, tone?: "ok" | "warn") => void;
};

const TAB_LABELS: Record<ConstructionTab, Record<Lang, string>> = {
  gantt: tr("Gantt", "工期甘特", "工期甘特", "工程表"),
  inspection: tr("QC & Photos", "现场验收", "現場驗收", "現場検査"),
  ledger: tr("Ledger & Bid", "记账比价", "記帳比價", "会計・比較"),
  calculators: tr("Takeoff ×14", "辅材算量", "輔材算量", "資材積算"),
};

function fmtMoney(currency: string, val: number): string {
  const sign = val < 0 ? "-" : "";
  return `${sign}${currency} ${Math.abs(Math.round(val)).toLocaleString("en")}`;
}

export function ConstructionCommandPanel({
  design,
  fp,
  lang,
  homeName,
  readOnly,
  isDemoReadOnly,
  isGuest,
  activeStageId,
  activeHouseStage,
  budgetLeadDays,
  initialTab = "gantt",
  onSelectHouseStage,
  onFocus3DStage,
  onSaveConstruction,
  onPhotoStateUpdated,
  onBlockedWrite,
  onNotify,
}: Props) {
  const [subTab, setSubTab] = useState<ConstructionTab>(initialTab);
  const [selectedHousePhase, setSelectedHousePhase] = useState<HouseStage | "all">("all");
  const [factoryOrders, setFactoryOrders] = useState<FactoryOrderBrief[]>([]);
  // In read-only / demo mode, allow interactive local exploration (preview) while blocking persistence with login prompt
  const demoSeed = useMemo(() => buildDemoConstructionState(design, fp), [design.id, design.market, fp]);
  const [previewState, setPreviewState] = useState<ConstructionCommandState | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/designs/${encodeURIComponent(design.id)}/factory-progress`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { orders?: FactoryOrderBrief[] } | null) => {
        if (!cancelled && Array.isArray(data?.orders)) {
          setFactoryOrders(data.orders);
        }
      })
      .catch(() => {
        /* guest / offline fallback: keep empty */
      });
    return () => {
      cancelled = true;
    };
  }, [design.id]);

  const effectiveState: ConstructionCommandState = useMemo(() => {
    if (previewState) return previewState;
    if (design.construction) return design.construction;
    if (isDemoReadOnly || isGuest) return demoSeed;
    return {};
  }, [previewState, design.construction, isDemoReadOnly, isGuest, demoSeed]);

  const gantt = useMemo(
    () => buildConstructionGantt(design, fp, { stateOverride: effectiveState }),
    [design, fp, effectiveState],
  );

  const inspection = useMemo(
    () => buildSiteInspectionSummary(design, fp, effectiveState),
    [design, fp, effectiveState],
  );

  const ledger = useMemo(
    () => summarizeExpenseLedger(design, fp, { stateOverride: effectiveState, homeName }),
    [design, fp, effectiveState, homeName],
  );

  const materialItems = effectiveState.materials?.items ?? [];
  const comparison = useMemo(
    () => evaluateMaterialComparisons(materialItems, gantt),
    [materialItems, gantt],
  );

  // 4-Stage Aggregated Overview (毛坯 / 硬装 / 软装 / 家具入场)
  const fourStageOverview = useMemo(
    () => aggregateFourStageOverview(gantt.stages, ledger.categories),
    [gantt.stages, ledger.categories],
  );

  // Stage 4 Furniture Procurement Reverse-Schedule Bridge (from timeline.ts)
  const furnitureTimeline = useMemo(() => {
    const inferredLead =
      budgetLeadDays ??
      Math.max(
        15,
        ...(design.placements ?? []).map((p) => findItem(p.itemId)?.leadDays ?? 20),
      );
    return buildTimeline(
      { leadDays: inferredLead, market: design.market },
      design.moveIn || gantt.endDate,
    );
  }, [budgetLeadDays, design.placements, design.market, design.moveIn, gantt.endDate]);

  function handleSelectHousePhaseCard(phase: HouseStage) {
    const nextFilter: HouseStage | "all" = selectedHousePhase === phase ? "all" : phase;
    setSelectedHousePhase(nextFilter);
    // Always sync 3D viewport to the clicked phase so 3D and Construction Panel stay tightly coupled
    onSelectHouseStage?.(phase);
    // Keep inspection phase tab aligned when filtered
    const firstMatchingInspection = inspection.phases.find(
      (p) => INSPECTION_PHASE_TO_HOUSE_PHASE[p.checklist.phase] === phase,
    );
    if (firstMatchingInspection) {
      setSelectedPhase(firstMatchingInspection.checklist.phase);
    }
  }

  const [saving, setSaving] = useState(false);

  async function commitState(
    next: ConstructionCommandState,
    actionLabel: string,
    opts?: { allowLocalPreview?: boolean },
  ) {
    if (readOnly) {
      if (opts?.allowLocalPreview) {
        setPreviewState(next);
      }
      onBlockedWrite(actionLabel);
      return false;
    }
    setSaving(true);
    try {
      const ok = await onSaveConstruction(next);
      if (ok) setPreviewState(null);
      return ok;
    } finally {
      setSaving(false);
    }
  }

  // ---------- Tab 1: Gantt Handlers ----------
  function updateSchedule(patch: Partial<NonNullable<ConstructionCommandState["schedule"]>>, actionLabel: string) {
    const curSched = effectiveState.schedule ?? {
      startDate: gantt.startDate,
      includeDemolition: gantt.includeDemolition,
      includeFloorHeating: gantt.includeFloorHeating,
      includeBalconyEnclosure: gantt.includeBalconyEnclosure,
      stages: {},
    };
    const next: ConstructionCommandState = {
      ...effectiveState,
      schedule: {
        ...curSched,
        ...patch,
        stages: { ...curSched.stages, ...(patch.stages ?? {}) },
      },
    };
    void commitState(next, actionLabel, { allowLocalPreview: true });
  }

  function cycleStageStatus(stageId: ConstructionStageId, curStatus: (typeof gantt.stages)[number]["status"]) {
    const curStage = gantt.stages.find((s) => s.id === stageId);
    const nextStatus = nextStageStatus(curStatus);
    updateSchedule(
      {
        stages: {
          [stageId]: {
            status: nextStatus,
            durationDays: curStage?.durationDays,
            note: curStage?.note,
            updatedAt: Date.now(),
          },
        },
      },
      lang === "en" ? "Save stage status" : "保存施工阶段状态",
    );
  }

  function updateStageDuration(stageId: ConstructionStageId, days: number) {
    const clamped = Math.max(1, Math.min(60, Math.round(days)));
    const curStage = gantt.stages.find((s) => s.id === stageId);
    updateSchedule(
      {
        stages: {
          [stageId]: {
            status: curStage?.status ?? "not_started",
            durationDays: clamped,
            note: curStage?.note,
            updatedAt: Date.now(),
          },
        },
      },
      lang === "en" ? "Save stage duration" : "保存施工天数调整",
    );
  }

  // ---------- Tab 2: 7-Phase Site Inspection & Photo Archive ----------
  const [selectedPhase, setSelectedPhase] = useState<RenoPhase>("mep_rough_in");
  const activePhase = inspection.phases.find((p) => p.checklist.phase === selectedPhase) ?? inspection.phases[0];
  const [photoCaption, setPhotoCaption] = useState("");
  const [photoUploading, setPhotoUploading] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<SiteInspectionPhoto | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function updateCheckItem(itemId: string, status: InspectionCheckStatus, note?: string) {
    const curIns = effectiveState.inspections ?? { checks: {}, photos: [] };
    const existing = curIns.checks[itemId];
    const nextStatus = existing?.status === status && note === undefined ? "pending" : status;
    const next: ConstructionCommandState = {
      ...effectiveState,
      inspections: {
        ...curIns,
        checks: {
          ...curIns.checks,
          [itemId]: {
            status: nextStatus,
            note: note !== undefined ? note : existing?.note,
            updatedAt: Date.now(),
          },
        },
      },
    };
    void commitState(next, lang === "en" ? "Save inspection record" : "保存现场验收记录", { allowLocalPreview: true });
  }

  async function handlePhotoFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    if (readOnly) {
      onBlockedWrite(lang === "en" ? "Upload site inspection photos" : "上传隐蔽工程实景留底照片");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    setPhotoUploading(true);
    try {
      let latestDesign: Design | null = null;
      let uploaded = 0;
      for (const file of Array.from(files).slice(0, 6)) {
        const prepared = await prepareRasterPlanUpload(file, {
          maxDim: 1920,
          maxBytes: 3.5 * 1024 * 1024,
        });
        try {
          const fd = new FormData();
          fd.append("file", prepared.blob, file.name || `site.${prepared.format}`);
          fd.append("phase", selectedPhase);
          if (photoCaption.trim()) fd.append("caption", photoCaption.trim());
          const res = await fetch(`/api/designs/${encodeURIComponent(design.id)}/site-photos`, {
            method: "POST",
            body: fd,
          });
          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(errJson.error || `HTTP ${res.status}`);
          }
          const json = (await res.json()) as { design?: Design };
          if (json.design) latestDesign = json.design;
          uploaded += 1;
        } finally {
          URL.revokeObjectURL(prepared.previewUrl);
        }
      }
      if (latestDesign) {
        setPreviewState(null);
        onPhotoStateUpdated(latestDesign);
      }
      setPhotoCaption("");
      onNotify(
        lang === "en"
          ? `Uploaded ${uploaded} site photo(s) to ${activePhase?.checklist.title.en ?? selectedPhase}.`
          : `已安全留底 ${uploaded} 张现场实景照片。`,
        "ok",
      );
    } catch (e) {
      onNotify((e as Error).message || "上传失败", "warn");
    } finally {
      setPhotoUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleDeletePhoto(photoId: string) {
    if (readOnly) {
      onBlockedWrite(lang === "en" ? "Delete site photo" : "删除留底照片");
      return;
    }
    const res = await fetch(
      `/api/designs/${encodeURIComponent(design.id)}/site-photos?photoId=${encodeURIComponent(photoId)}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      const json = (await res.json()) as { design?: Design };
      if (json.design) onPhotoStateUpdated(json.design);
      if (lightboxPhoto?.id === photoId) setLightboxPhoto(null);
      onNotify(lang === "en" ? "Photo deleted." : "已删除该留底照片。", "ok");
    }
  }

  function handleExportInspectionSheet() {
    const html = generateInspectionReportHtml(design, fp, lang, effectiveState);
    const win = window.open("", "_blank", "noopener,noreferrer");
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 250);
    } else {
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `site-inspection-${design.id}.html`;
      a.click();
      URL.revokeObjectURL(url);
    }
  }

  // ---------- Tab 3: Ledger + Multi-Vendor Material Comparison ----------
  const [expCat, setExpCat] = useState<ExpenseCategory>("mep");
  const [expAmt, setExpAmt] = useState("");
  const [expKind, setExpKind] = useState<PaymentKind>("progress");
  const [expVendor, setExpVendor] = useState("");
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expNote, setExpNote] = useState("");
  const [showAddMat, setShowAddMat] = useState(false);
  const [newMatName, setNewMatName] = useState("");
  const [newMatCat, setNewMatCat] = useState<MaterialCategory>("tiles");
  const [newMatStage, setNewMatStage] = useState<ConstructionStageId>("tiling_masonry");
  const [newMatLead, setNewMatLead] = useState("10");
  const [addingVendorFor, setAddingVendorFor] = useState<string | null>(null);
  const [vBrand, setVBrand] = useState("");
  const [vShop, setVShop] = useState("");
  const [vUnitPrice, setVUnitPrice] = useState("");
  const [vUnit, setVUnit] = useState("㎡");
  const [vQty, setVQty] = useState("1");
  const [vPros, setVPros] = useState("");

  function handleAddExpense() {
    const amt = Number(expAmt);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify(lang === "en" ? "Enter a valid positive amount." : "请输入有效的支出金额。", "warn");
      return;
    }
    const entry: ExpenseEntry = {
      id: `exp_${Date.now().toString(36)}`,
      category: expCat,
      amountLocal: Math.round(amt * 100) / 100,
      paymentKind: expKind,
      vendor: expVendor.trim() || (lang === "en" ? "Contractor / Vendor" : "工长/商家"),
      date: expDate || new Date().toISOString().slice(0, 10),
      ...(expNote.trim() ? { note: expNote.trim() } : {}),
      createdAt: Date.now(),
    };
    const curLedger = effectiveState.ledger ?? { expenses: [] };
    const next: ConstructionCommandState = {
      ...effectiveState,
      ledger: {
        ...curLedger,
        expenses: [entry, ...(curLedger.expenses ?? [])],
      },
    };
    void commitState(next, lang === "en" ? "Record renovation expense" : "记一笔装修实支", { allowLocalPreview: true });
    setExpAmt("");
    setExpNote("");
  }

  function handleDeleteExpense(entryId: string) {
    const curLedger = effectiveState.ledger ?? { expenses: [] };
    const next: ConstructionCommandState = {
      ...effectiveState,
      ledger: {
        ...curLedger,
        expenses: (curLedger.expenses ?? []).filter((e) => e.id !== entryId),
      },
    };
    void commitState(next, lang === "en" ? "Delete expense entry" : "删除实支记录", { allowLocalPreview: true });
  }

  function handleSelectVendor(itemId: string, vendorId: string) {
    const nextItems = selectMaterialVendor(materialItems, itemId, vendorId);
    const next: ConstructionCommandState = {
      ...effectiveState,
      materials: { items: nextItems },
    };
    void commitState(next, lang === "en" ? "Select material vendor" : "选定主材供应商", { allowLocalPreview: true });
  }

  function handleChangeMaterialStatus(itemId: string, status: ProcurementStatus) {
    const nextItems = materialItems.map((it) => (it.id === itemId ? { ...it, status } : it));
    const next: ConstructionCommandState = {
      ...effectiveState,
      materials: { items: nextItems },
    };
    void commitState(next, lang === "en" ? "Update procurement status" : "更新主材采购状态", { allowLocalPreview: true });
  }

  function handleAddMaterial() {
    if (!newMatName.trim()) return;
    const item: MaterialCompareItem = {
      id: `mat_${Date.now().toString(36)}`,
      category: newMatCat,
      name: newMatName.trim(),
      linkedStageId: newMatStage,
      leadDaysBeforeStage: Math.max(0, Math.min(60, Number(newMatLead) || 10)),
      status: "comparing",
      vendors: [],
    };
    const next: ConstructionCommandState = {
      ...effectiveState,
      materials: { items: [item, ...materialItems] },
    };
    void commitState(next, lang === "en" ? "Add material to compare" : "新增主材比价项", { allowLocalPreview: true });
    setNewMatName("");
    setShowAddMat(false);
    setAddingVendorFor(item.id);
  }

  function handleAddVendor(itemId: string) {
    const unitPrice = Number(vUnitPrice);
    const qty = Number(vQty) || 1;
    if (!vBrand.trim() || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      onNotify(lang === "en" ? "Enter brand/model and valid unit price." : "请填写品牌型号与有效单价。", "warn");
      return;
    }
    const nextItems = materialItems.map((it) => {
      if (it.id !== itemId) return it;
      return {
        ...it,
        vendors: [
          ...it.vendors,
          {
            id: `v_${Date.now().toString(36)}`,
            brandModel: vBrand.trim(),
            shop: vShop.trim() || (lang === "en" ? "Store" : "门店"),
            unitPriceLocal: unitPrice,
            unit: vUnit.trim() || "㎡",
            qty: Math.max(0.1, qty),
            ...(vPros.trim() ? { prosCons: vPros.trim() } : {}),
          },
        ],
      };
    });
    const next: ConstructionCommandState = {
      ...effectiveState,
      materials: { items: nextItems },
    };
    void commitState(next, lang === "en" ? "Add vendor quote" : "添加候选店铺报价", { allowLocalPreview: true });
    setVBrand("");
    setVShop("");
    setVUnitPrice("");
    setVPros("");
    setAddingVendorFor(null);
  }

  // ---------- Tab 4: All 14 indoor.ts Calculators ----------
  const [calcId, setCalcId] = useState<CalculatorId>("paint");
  const [calcCoats, setCalcCoats] = useState(2);
  const [calcPrimer, setCalcPrimer] = useState(true);
  const [calcCeiling, setCalcCeiling] = useState(true);
  const [calcPattern, setCalcPattern] = useState<FastTilePattern>("straight");
  const [calcWaste, setCalcWaste] = useState(10);
  const [calcShowerH, setCalcShowerH] = useState(1.8);
  const [calcTier, setCalcTier] = useState<RemodelTier>("mid");
  const [calcCeilingH, setCalcCeilingH] = useState(design.electric?.ceilingH ?? 2.65);
  const [calcOverhead, setCalcOverhead] = useState(8);
  const [calcContingency, setCalcContingency] = useState(10);
  const [calcRoomId, setCalcRoomId] = useState<string>("all");

  const calcResult = useMemo(() => {
    return runCalculator(calcId, {
      fp: fp ?? undefined,
      roomIds: calcRoomId === "all" ? undefined : [calcRoomId],
      market: design.market,
      units: unitsOf(design),
      ceilingH: calcCeilingH,
      coats: calcCoats,
      includePrimer: calcPrimer,
      includeCeiling: calcCeiling,
      tilePattern: calcPattern,
      wastePct: calcWaste,
      showerWallH: calcShowerH,
      tier: calcTier,
      baseCostLocal: ledger.totalBudgetLocal,
      overheadPct: calcOverhead,
      contingencyPct: calcContingency,
    });
  }, [
    calcId,
    fp,
    calcRoomId,
    design,
    calcCeilingH,
    calcCoats,
    calcPrimer,
    calcCeiling,
    calcPattern,
    calcWaste,
    calcShowerH,
    calcTier,
    ledger.totalBudgetLocal,
    calcOverhead,
    calcContingency,
  ]);

  const urgentCount = gantt.urgentReminders.length + comparison.urgentCount;

  const filteredGanttStages = useMemo(
    () =>
      selectedHousePhase === "all"
        ? gantt.stages
        : gantt.stages.filter((s) => s.housePhase === selectedHousePhase),
    [gantt.stages, selectedHousePhase],
  );

  const filteredInspectionPhases = useMemo(
    () =>
      selectedHousePhase === "all"
        ? inspection.phases
        : inspection.phases.filter(
            (p) => INSPECTION_PHASE_TO_HOUSE_PHASE[p.checklist.phase] === selectedHousePhase,
          ),
    [inspection.phases, selectedHousePhase],
  );

  const effectiveActivePhase =
    filteredInspectionPhases.find((p) => p.checklist.phase === selectedPhase) ??
    filteredInspectionPhases[0] ??
    activePhase;

  const filteredLedgerCategories = useMemo(
    () =>
      selectedHousePhase === "all"
        ? ledger.categories
        : ledger.categories.filter(
            (c) => EXPENSE_CATEGORY_TO_PHASE[c.category] === selectedHousePhase,
          ),
    [ledger.categories, selectedHousePhase],
  );

  const filteredExpenses = useMemo(() => {
    const all = effectiveState.ledger?.expenses ?? [];
    if (selectedHousePhase === "all") return all;
    return all.filter((e) => EXPENSE_CATEGORY_TO_PHASE[e.category] === selectedHousePhase);
  }, [effectiveState.ledger?.expenses, selectedHousePhase]);

  return (
    <div className="wb-drawer-stack cc-root" data-testid="construction-command-panel">
      {/* Compact Read-Only Demo Banner */}
      {readOnly && (
        <div className="cc-demo-note" data-testid="cc-readonly-banner">
          <span>
            {lang === "en"
              ? "Previewing interactive construction showcase — click any phase or Gantt stage to sync 3D layers. Sign in to save & upload photos."
              : "示范屋可完整体验四阶段 3D 联动甘特图、验收清单与比价样例；登录后即可保存排期、记账与上传实景留底。"}
          </span>
        </div>
      )}

      {/* Top 4-Stage Master Overview Strip (1. 毛坯 / 2. 硬装 / 3. 软装 / 4. 家具入场) */}
      <div className="cc-four-stage-wrap" data-testid="cc-four-stage-overview">
        <div className="row-between cc-four-stage-head">
          <strong className="small">
            {lang === "en" ? "4-Stage Renovation Overview" : "四阶段总览 · 点选联动 3D"}
          </strong>
          {selectedHousePhase !== "all" ? (
            <button
              type="button"
              className="cc-phase-reset-btn"
              data-testid="cc-phase-filter-all"
              onClick={() => setSelectedHousePhase("all")}
            >
              {lang === "en" ? "Show All 4" : "查看全部 4 阶段"}
            </button>
          ) : (
            <span className="muted tiny">
              {lang === "en" ? "Click to filter & sync 3D" : "点击筛选并切换 3D 视图"}
            </span>
          )}
        </div>
        <div className="cc-four-stage-grid" role="group" aria-label={lang === "en" ? "Four Renovation Phases" : "四阶段装修总览"}>
          {fourStageOverview.map((ov) => {
            const isFiltered = selectedHousePhase === ov.phase;
            const is3dActive = activeHouseStage === ov.phase;
            return (
              <button
                key={ov.phase}
                type="button"
                data-testid={`cc-house-phase-${ov.phase}`}
                aria-pressed={isFiltered}
                className={`cc-four-stage-card${isFiltered ? " selected" : ""}${is3dActive ? " synced-3d" : ""}`}
                style={{ "--phase-accent": ov.meta.accentColor } as React.CSSProperties}
                onClick={() => handleSelectHousePhaseCard(ov.phase)}
              >
                <div className="cc-fs-top">
                  <span className="cc-fs-title">
                    <i style={{ background: ov.meta.accentColor }} aria-hidden="true" />
                    <b>{ov.meta.title[lang]}</b>
                  </span>
                  <span className="cc-fs-days">
                    {ov.totalDays}{lang === "en" ? "d" : "天"}
                  </span>
                </div>
                <div className="cc-fs-budget">
                  <span className="cc-fs-paid">{fmtMoney(ledger.currency, ov.paidLocal)}</span>
                  <span className="muted"> / {fmtMoney(ledger.currency, ov.budgetLocal)}</span>
                </div>
                <div className="cc-fs-prog-row">
                  <div className="cc-fs-bar" aria-hidden="true">
                    <i style={{ width: `${ov.progressPct}%`, background: ov.meta.accentColor }} />
                  </div>
                  <span className="cc-fs-pct">
                    {ov.completedStageCount}/{ov.stageCount}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4 Compact Tabs */}
      <SegmentedTabs
        value={subTab}
        onChange={setSubTab}
        ariaLabel={lang === "en" ? "Construction Command Tabs" : "施工控费功能切换"}
        compact
        columns={2}
        items={[
          { id: "gantt", label: TAB_LABELS.gantt[lang], badge: gantt.urgentReminders.length || undefined, badgeTone: gantt.urgentReminders.length ? "warn" : undefined },
          { id: "inspection", label: TAB_LABELS.inspection[lang], badge: inspection.needsFixCount || undefined, badgeTone: inspection.needsFixCount ? "risk" : undefined },
          { id: "ledger", label: TAB_LABELS.ledger[lang], badge: ledger.changeOrderAlert || ledger.overBudgetCategories.length > 0 ? "!" : undefined, badgeTone: ledger.changeOrderAlert || ledger.overBudgetCategories.length > 0 ? "risk" : undefined },
          { id: "calculators", label: TAB_LABELS.calculators[lang] },
        ]}
      />

      {/* ==================== TAB 1: GANTT + 3D LINK ==================== */}
      {subTab === "gantt" && (
        <div className="wb-drawer-section" data-testid="cc-tab-gantt">
          <div className="dark-card cc-hero-card">
            <div className="row-between">
              <span className="on-dark-muted small">
                {lang === "en" ? "Full 4-Stage Schedule · 12 Milestones" : "四阶段全链路排期 · 12 道关键工序"}
              </span>
              <span className="cc-pill-light">
                {gantt.completedCount}/{gantt.stages.filter((s) => !s.skipped).length} · {gantt.progressPct}%
              </span>
            </div>
            <div className="cc-hero-dates">
              <b>{gantt.totalDays} {lang === "en" ? "days" : "天"}</b>
              <span className="on-dark-muted tiny">
                {gantt.startDate} → {gantt.endDate} · {gantt.areaM2}㎡
              </span>
            </div>
            <div className="cc-progress-track">
              <i style={{ width: `${gantt.progressPct}%` }} />
            </div>

            <div className="cc-sched-controls">
              <label className="cc-inline-date">
                <span>{lang === "en" ? "Kickoff" : "开工日"}</span>
                <input
                  type="date"
                  value={gantt.startDate}
                  disabled={saving}
                  data-testid="cc-start-date-input"
                  onChange={(e) => {
                    if (e.target.value) {
                      updateSchedule({ startDate: e.target.value }, lang === "en" ? "Update kickoff date" : "修改开工日期");
                    }
                  }}
                />
              </label>
              <div className="cc-toggle-row">
                <button
                  type="button"
                  className={`cc-chip-btn${gantt.includeDemolition ? " on" : ""}`}
                  onClick={() => updateSchedule({ includeDemolition: !gantt.includeDemolition }, "切换拆改工序")}
                >
                  {lang === "en" ? "Demolition" : "含拆改"}
                </button>
                <button
                  type="button"
                  className={`cc-chip-btn${gantt.includeFloorHeating ? " on" : ""}`}
                  onClick={() => updateSchedule({ includeFloorHeating: !gantt.includeFloorHeating }, "切换地暖工序")}
                >
                  {lang === "en" ? "Floor Heat" : "含地暖"}
                </button>
                <button
                  type="button"
                  className={`cc-chip-btn${gantt.includeBalconyEnclosure ? " on" : ""}`}
                  onClick={() => updateSchedule({ includeBalconyEnclosure: !gantt.includeBalconyEnclosure }, "切换封窗工序")}
                >
                  {lang === "en" ? "Windows" : "含封窗"}
                </button>
              </div>
            </div>
          </div>

          {urgentCount > 0 && (
            <div className="cc-alert-box warn" data-testid="cc-gantt-urgent-alerts">
              <b>⚠ {lang === "en" ? "Lead-Time Procurement Alerts" : "前置主材下单倒排提醒"}</b>
              <ul>
                {gantt.urgentReminders.slice(0, 3).map((r) => (
                  <li key={r.id}>
                    <span className={`cc-sev ${r.severity}`}>{r.deadlineDate}</span> {r.text[lang]}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="soft-card cc-gantt-list">
            <div className="row-between" style={{ marginBottom: 6 }}>
              <strong className="small">
                {selectedHousePhase === "all"
                  ? (lang === "en" ? "Click any stage to sync 3D view" : "点击任意工序立即联动 3D 阶段视口")
                  : `${getRenovationPhaseMeta(selectedHousePhase).title[lang]} · ${filteredGanttStages.length} ${lang === "en" ? "stages" : "道工序"}`}
              </strong>
              <span className="muted tiny">{lang === "en" ? "Timeline Bar" : "甘特进度条"}</span>
            </div>
            {filteredGanttStages.map((st) => {
              const leftPct = gantt.totalDays > 0 ? (st.startDayOffset / gantt.totalDays) * 100 : 0;
              const widthPct = gantt.totalDays > 0 ? Math.max(4, (st.durationDays / gantt.totalDays) * 100) : 10;
              const isLinked = activeStageId === st.id;
              const phaseMeta = getRenovationPhaseMeta(st.housePhase);
              return (
                <div
                  key={st.id}
                  className={`cc-stage-card${isLinked ? " linked" : ""}${st.skipped ? " skipped" : ""}`}
                  data-testid={`cc-stage-${st.id}`}
                  onClick={() => {
                    if (!st.skipped) onFocus3DStage(st.view3d);
                  }}
                >
                  <div className="cc-stage-head">
                    <div className="cc-stage-title">
                      <div className="cc-stage-title-row">
                        <span
                          className="cc-stage-phase-tag"
                          style={{ background: phaseMeta.badgeBg, color: phaseMeta.accentColor }}
                        >
                          {phaseMeta.shortTitle[lang]}
                        </span>
                        <b>{st.name[lang]}</b>
                      </div>
                      <span className="muted tiny">
                        {st.skipped
                          ? (lang === "en" ? "Skipped" : "本案不含")
                          : `${st.startDate.slice(5)} ~ ${st.endDate.slice(5)} · ${st.durationDays}${lang === "en" ? "d" : "天"}`}
                      </span>
                    </div>
                    {!st.skipped && (
                      <div className="cc-stage-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className={`cc-status-pill ${st.status}`}
                          data-testid={`cc-stage-status-${st.id}`}
                          onClick={() => cycleStageStatus(st.id, st.status)}
                          title={lang === "en" ? "Click to advance status" : "点击流转阶段状态"}
                        >
                          {STAGE_STATUS_LABELS[st.status][lang]}
                        </button>
                      </div>
                    )}
                  </div>

                  {!st.skipped && (
                    <>
                      <div className="cc-gantt-track" aria-hidden="true">
                        <div
                          className={`cc-gantt-bar ${st.status}`}
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            background: st.status === "passed" ? "#10B981" : st.view3d.accentColor,
                          }}
                        />
                      </div>

                      <div className="cc-stage-meta">
                        <button
                          type="button"
                          className="cc-3d-link-btn"
                          data-testid={`cc-stage-3d-${st.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onFocus3DStage(st.view3d);
                          }}
                        >
                          🎯 {st.view3d.label[lang]}
                        </button>
                        <div className="cc-dur-edit" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            aria-label="decrease days"
                            onClick={() => updateStageDuration(st.id, st.durationDays - 1)}
                          >
                            −
                          </button>
                          <span>{st.durationDays}d</span>
                          <button
                            type="button"
                            aria-label="increase days"
                            onClick={() => updateStageDuration(st.id, st.durationDays + 1)}
                          >
                            +
                          </button>
                        </div>
                      </div>

                      {st.reminders.length > 0 && (
                        <div className="cc-rem-list">
                          {st.reminders.map((r) => (
                            <span
                              key={r.id}
                              className={`cc-rem-badge ${r.satisfied ? "ok" : r.severity}`}
                            >
                              {r.satisfied ? "✓" : r.severity === "urgent" ? "🔴" : "🟠"} {r.text[lang]}（{lang === "en" ? "by" : "截止"} {r.deadlineDate.slice(5)}）
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* Stage 4 Supply-Chain & Factory Fulfillment Bridge (eliminates split between site Gantt & furniture procurement) */}
          {(selectedHousePhase === "all" || selectedHousePhase === "furnish") && (
            <div className="soft-card cc-supply-bridge" data-testid="cc-furnish-supply-bridge">
              <div className="row-between" style={{ marginBottom: 6 }}>
                <strong className="small">
                  🚚 {lang === "en" ? "Stage 4 · Furniture Procurement & Factory Sync" : "4. 家具入场 · 采购倒排与佛山产线联动"}
                </strong>
                <span className={`cc-tl-badge ${furnitureTimeline.status}`}>
                  {furnitureTimeline.status === "ok"
                    ? (lang === "en" ? "On Track" : "排期充裕")
                    : furnitureTimeline.status === "tight"
                      ? (lang === "en" ? "Tight" : "节点偏紧")
                      : (lang === "en" ? "Urgent" : "需加急")}
                </span>
              </div>
              <p className="muted tiny" style={{ margin: "0 0 8px", lineHeight: 1.45 }}>
                {timelineSummary(furnitureTimeline, lang, design.market)}
              </p>
              <div className="cc-supply-milestones">
                <div>
                  <span className="muted tiny">{lang === "en" ? "Latest RFQ" : "最晚询价复尺"}</span>
                  <b>{furnitureTimeline.latestRfq}</b>
                </div>
                <div>
                  <span className="muted tiny">{lang === "en" ? "Deposit & Produce" : "定金排产日"}</span>
                  <b>{furnitureTimeline.latestOrder}</b>
                </div>
                <div>
                  <span className="muted tiny">{lang === "en" ? "Target Move-In" : "目标入住日"}</span>
                  <b>{furnitureTimeline.moveIn}</b>
                </div>
              </div>
              {factoryOrders.length > 0 ? (
                <div className="cc-factory-sync-list">
                  {factoryOrders.slice(0, 3).map((ord) => (
                    <div key={ord.orderId} className="cc-factory-sync-row">
                      <span>
                        <b>{ord.factoryName}</b> · {ord.itemCount}{lang === "en" ? " pcs" : "件"}
                      </span>
                      <span className="cc-factory-sync-stage">
                        {ord.stageLabel} ({ord.stageIndex + 1}/{ord.totalStages})
                        {ord.etaDays != null ? ` · ETA ${ord.etaDays}d` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted tiny" style={{ marginTop: 6 }}>
                  {lang === "en"
                    ? `${design.placements.length} catalog item(s) planned · Send RFQs from the Order drawer to sync live Foshan factory stages here.`
                    : `当前已配 ${design.placements.length} 件家具/软装 · 在「落单」抽屉向佛山工厂发单后，此处自动实时同步 6 道车间排产进度。`}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: 9-PHASE SITE INSPECTION & PHOTOS ==================== */}
      {subTab === "inspection" && (
        <div className="wb-drawer-section" data-testid="cc-tab-inspection">
          <div className="dark-card cc-hero-card">
            <div className="row-between">
              <span className="on-dark-muted small">
                {lang === "en" ? "9-Phase Site, Soft-Decor & Delivery QC" : "9 阶段全链路验收（含软装与家具拆箱）"}
              </span>
              <span className="cc-pill-light">
                {inspection.passedCount}/{inspection.totalItems} · {inspection.overallPct}%
              </span>
            </div>
            <div className="cc-progress-track">
              <i style={{ width: `${inspection.overallPct}%` }} />
            </div>
            <div className="row-between" style={{ marginTop: 8, gap: 6, flexWrap: "wrap" }}>
              <span className="on-dark-muted tiny">
                {lang === "en"
                  ? `Needs fix: ${inspection.needsFixCount} · Photos: ${inspection.totalPhotos}`
                  : `需整改：${inspection.needsFixCount} 项 · 实景留底照：${inspection.totalPhotos} 张`}
              </span>
              <button
                type="button"
                className="cc-export-btn"
                data-testid="cc-export-inspection-btn"
                onClick={handleExportInspectionSheet}
              >
                🖨 {lang === "en" ? "Print / Export Sheet" : "导出/打印验收记录表"}
              </button>
            </div>
          </div>

          {/* 9-Phase Selector Pills (filtered when a top-level house phase is selected) */}
          <div className="cc-phase-pills" role="tablist">
            {filteredInspectionPhases.map((p) => {
              const globalIdx = inspection.phases.findIndex((x) => x.checklist.phase === p.checklist.phase);
              const active = p.checklist.phase === effectiveActivePhase?.checklist.phase;
              return (
                <button
                  key={p.checklist.phase}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`cc-phase-pill-${p.checklist.phase}`}
                  className={`cc-phase-pill${active ? " active" : ""}${p.needsFixCount > 0 ? " has-fix" : ""}`}
                  onClick={() => setSelectedPhase(p.checklist.phase)}
                >
                  <span>P{globalIdx + 1}</span>
                  <em>
                    {p.passedCount}/{p.totalItems - p.naCount}
                  </em>
                </button>
              );
            })}
          </div>

          {effectiveActivePhase && (
            <div className="soft-card cc-phase-card" data-testid="cc-active-phase-card">
              <div className="row-between" style={{ gap: 8 }}>
                <div>
                  <strong className="small">{effectiveActivePhase.checklist.title[lang]}</strong>
                  <div className="muted tiny">
                    {effectiveActivePhase.passedCount}/{effectiveActivePhase.totalItems - effectiveActivePhase.naCount} ({effectiveActivePhase.pct}%)
                    {effectiveActivePhase.needsFixCount > 0 && (
                      <span className="cc-text-risk"> · {effectiveActivePhase.needsFixCount} {lang === "en" ? "fix" : "项待整改"}</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="cc-3d-link-btn"
                  onClick={() => onFocus3DStage(effectiveActivePhase.view3d)}
                >
                  🎯 3D
                </button>
              </div>

              <div className="cc-progress-track light">
                <i style={{ width: `${effectiveActivePhase.pct}%` }} />
              </div>

              <div className="cc-check-list">
                {effectiveActivePhase.checklist.items.map((item) => {
                  const rec = effectiveState.inspections?.checks?.[item.id];
                  const st: InspectionCheckStatus = rec?.status ?? "pending";
                  return (
                    <div key={item.id} className={`cc-check-item ${st}`} data-testid={`cc-check-${item.id}`}>
                      <div className="cc-check-text">
                        {item.critical && <span className="cc-crit-tag">{lang === "en" ? "KEY" : "必检"}</span>}
                        <span>{item.text[lang]}</span>
                      </div>
                      {item.threshold && <div className="cc-threshold">📏 {item.threshold}</div>}
                      <div className="cc-check-btns">
                        {(["passed", "needs_fix", "na"] as const).map((target) => (
                          <button
                            key={target}
                            type="button"
                            className={`cc-chk-btn ${target}${st === target ? " on" : ""}`}
                            data-testid={`cc-chk-${item.id}-${target}`}
                            onClick={() => updateCheckItem(item.id, target)}
                          >
                            {CHECK_STATUS_LABELS[target][lang]}
                          </button>
                        ))}
                      </div>
                      {(st === "needs_fix" || rec?.note) && (
                        <input
                          type="text"
                          className="cc-note-input"
                          placeholder={lang === "en" ? "Rectification note (e.g. re-tape conduit crossing)..." : "填写整改备注（如：客厅弱电交叉需补包锡箔纸）..."}
                          defaultValue={rec?.note ?? ""}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val !== (rec?.note ?? "")) {
                              updateCheckItem(item.id, st, val);
                            }
                          }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Hidden-Work Site Photo Archive */}
              <div className="cc-photo-section" data-testid="cc-photo-archive">
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <strong className="small">
                    📷 {lang === "en" ? "Concealed-Work Photo Archive" : "现场实景拍照留底"} ({effectiveActivePhase.photos.length})
                  </strong>
                </div>
                <div className="cc-photo-upload-row">
                  <input
                    type="text"
                    className="cc-note-input"
                    value={photoCaption}
                    onChange={(e) => setPhotoCaption(e.target.value)}
                    placeholder={lang === "en" ? "Photo label (e.g. Master bed N-wall pipes)..." : "留底标注（如：主卧北墙水电管线，日后打孔避让）"}
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={RASTER_IMAGE_ACCEPT}
                    multiple
                    hidden
                    onChange={(e) => void handlePhotoFiles(e.target.files)}
                  />
                  <button
                    type="button"
                    className="btn-pill primary small"
                    disabled={photoUploading}
                    data-testid="cc-upload-photo-btn"
                    onClick={() => {
                      if (readOnly) {
                        onBlockedWrite(lang === "en" ? "Upload site photos" : "上传隐蔽工程实景留底照片");
                        return;
                      }
                      fileInputRef.current?.click();
                    }}
                  >
                    {photoUploading ? "…" : lang === "en" ? "+ Upload" : "+ 拍照留底"}
                  </button>
                </div>

                {effectiveActivePhase.photos.length === 0 ? (
                  <p className="muted tiny" style={{ margin: "6px 0 0" }}>
                    {lang === "en"
                      ? "No photos in this phase yet. Supports JPG/PNG/WebP with auto-compression."
                      : "本阶段暂未上传实景留底照。支持 JPG/JPEG/PNG/WebP 并自动压缩防超限。"}
                  </p>
                ) : (
                  <div className="cc-photo-grid">
                    {effectiveActivePhase.photos.map((ph) => {
                      const src = ph.demoPreviewSvg ?? sitePhotoUrl(design.id, ph.id);
                      return (
                        <div key={ph.id} className="cc-photo-card">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={src}
                            alt={ph.caption}
                            onClick={() => setLightboxPhoto(ph)}
                          />
                          <div className="cc-photo-cap" title={ph.caption}>{ph.caption}</div>
                          {!ph.demoPreviewSvg && (
                            <button
                              type="button"
                              className="cc-photo-del"
                              aria-label="delete photo"
                              onClick={() => void handleDeletePhoto(ph.id)}
                            >
                              ×
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Lightbox Modal */}
          {lightboxPhoto && (
            <div className="cc-lightbox" onClick={() => setLightboxPhoto(null)} role="dialog" aria-modal="true">
              <div className="cc-lightbox-inner" onClick={(e) => e.stopPropagation()}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={lightboxPhoto.demoPreviewSvg ?? sitePhotoUrl(design.id, lightboxPhoto.id)}
                  alt={lightboxPhoto.caption}
                />
                <p>{lightboxPhoto.caption}</p>
                <button type="button" className="btn-pill ghost small" onClick={() => setLightboxPhoto(null)}>
                  {lang === "en" ? "Close" : "关闭预览"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: EXPENSE LEDGER + MATERIAL COMPARISON ==================== */}
      {subTab === "ledger" && (
        <div className="wb-drawer-section" data-testid="cc-tab-ledger">
          {/* Top 4 KPI Dashboard */}
          <div className="dark-card cc-kpi-card">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <span className="on-dark-muted small">
                {lang === "en" ? "Whole-Home Landing Ledger (13 Buckets)" : "全屋真实落地总账（含软装/封窗/拆改/家电）"}
              </span>
              <span className="cc-pill-light">{ledger.paidPct}% {lang === "en" ? "paid" : "已付"}</span>
            </div>
            <div className="cc-kpi-grid">
              <div className="cc-kpi-cell">
                <span>{lang === "en" ? "Total Budget" : "全屋总预算"}</span>
                <b data-testid="cc-kpi-budget">{fmtMoney(ledger.currency, ledger.totalBudgetLocal)}</b>
              </div>
              <div className="cc-kpi-cell">
                <span>{lang === "en" ? "Paid Actual" : "已实付"}</span>
                <b data-testid="cc-kpi-paid">{fmtMoney(ledger.currency, ledger.totalPaidLocal)}</b>
              </div>
              <div className="cc-kpi-cell">
                <span>{lang === "en" ? "Remaining" : "剩余可用"}</span>
                <b className={ledger.remainingLocal < 0 ? "risk" : ""}>{fmtMoney(ledger.currency, ledger.remainingLocal)}</b>
              </div>
              <div className={`cc-kpi-cell${ledger.changeOrderAlert ? " alert" : ""}`}>
                <span>{lang === "en" ? "Change Orders" : "现场增项"}</span>
                <b data-testid="cc-kpi-changeorder">
                  {fmtMoney(ledger.currency, ledger.changeOrderLocal)} ({ledger.changeOrderShareOfPaidPct}%)
                </b>
              </div>
            </div>
          </div>

          {/* Red Alert Banner (>10% Change Order or Over-Budget Category) */}
          {(ledger.changeOrderAlert || ledger.overBudgetCategories.length > 0) && (
            <div className="cc-alert-box risk" data-testid="cc-ledger-risk-alert">
              <b>🚨 {lang === "en" ? "Cost Overrun / Change-Order Alert" : "超支与增项红线预警（知乎避坑：增项严控 ≤10%）"}</b>
              <ul>
                {ledger.changeOrderAlert && (
                  <li>
                    {lang === "en"
                      ? `Change orders reached ${ledger.changeOrderShareOfPaidPct}% of paid expenses (> 10% safety redline)! Freeze verbal add-ons and require written unit-price sign-off.`
                      : `当前现场增项占已实付 ${ledger.changeOrderShareOfPaidPct}%（已突破 10% 红线）！务必立即叫停口头增项，要求工长书面签字报价后再施工。`}
                  </li>
                )}
                {ledger.overBudgetCategories.map((cat) => {
                  const row = ledger.categories.find((c) => c.category === cat);
                  if (!row) return null;
                  return (
                    <li key={cat}>
                      {row.label[lang]}：{lang === "en" ? "over budget by" : "已超预算"} {fmtMoney(ledger.currency, row.overrunLocal)}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* 13-Category Whole-Home Budget vs Paid Table (filtered by active house phase when selected) */}
          <details className="soft-card cc-details" open>
            <summary className="small">
              <strong>
                {selectedHousePhase === "all"
                  ? (lang === "en" ? "13-Category Full Budget Breakdown" : "全屋 13 大项预算 vs 实付明细")
                  : `${getRenovationPhaseMeta(selectedHousePhase).title[lang]} · ${lang === "en" ? "Budget Breakdown" : "预算与实付明细"}`}
              </strong>
              <span className="muted tiny">
                {lang === "en" ? "Incl. Soft Decor / Openings / Demo / Appliances" : "已补齐软装/封窗/拆改/洁具家电"}
              </span>
            </summary>
            <div className="cc-cat-list">
              {filteredLedgerCategories.map((c) => {
                const pct = c.budgetLocal > 0 ? Math.min(100, Math.round((c.paidLocal / c.budgetLocal) * 100)) : 0;
                return (
                  <div key={c.category} className={`cc-cat-row${c.overBudget ? " over" : ""}`}>
                    <div className="row-between">
                      <span className="cc-cat-name">
                        <b>{c.label[lang]}</b>
                        <em className="muted tiny">{c.sourceNote[lang]}</em>
                      </span>
                      <span className="cc-cat-nums">
                        <b className={c.overBudget ? "cc-text-risk" : ""}>{fmtMoney(ledger.currency, c.paidLocal)}</b>
                        <small className="muted"> / {fmtMoney(ledger.currency, c.budgetLocal)}</small>
                      </span>
                    </div>
                    <div className="cc-mini-bar">
                      <i style={{ width: `${pct}%`, background: c.overBudget ? "#DC2626" : "#2563EB" }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </details>

          {/* Record Actual Expense Form + History */}
          <div className="soft-card">
            <strong className="small" style={{ display: "block", marginBottom: 8 }}>
              🧾 {lang === "en" ? "Log Actual Payment" : "实支记账本 · 记一笔"}
            </strong>
            <div className="cc-form-grid">
              <select value={expCat} onChange={(e) => setExpCat(e.target.value as ExpenseCategory)} aria-label="expense category">
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{EXPENSE_CATEGORY_LABELS[c][lang]}</option>
                ))}
              </select>
              <select value={expKind} onChange={(e) => setExpKind(e.target.value as PaymentKind)} aria-label="payment kind">
                {PAYMENT_KINDS.map((k) => (
                  <option key={k} value={k}>{PAYMENT_KIND_LABELS[k][lang]}</option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                step="100"
                value={expAmt}
                onChange={(e) => setExpAmt(e.target.value)}
                placeholder={`${lang === "en" ? "Amount" : "金额"} (${ledger.currency})`}
                data-testid="cc-exp-amount"
              />
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
              />
              <input
                type="text"
                value={expVendor}
                onChange={(e) => setExpVendor(e.target.value)}
                placeholder={lang === "en" ? "Vendor / Foreman" : "商家 / 工长"}
              />
              <input
                type="text"
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                placeholder={lang === "en" ? "Note (optional)" : "备注（选填）"}
              />
            </div>
            <button
              type="button"
              className="btn-pill primary small"
              style={{ marginTop: 8, width: "100%" }}
              data-testid="cc-add-expense-btn"
              onClick={handleAddExpense}
            >
              + {lang === "en" ? "Add Expense Entry" : "记入装修实支账本"}
            </button>

            {filteredExpenses.length > 0 && (
              <div className="cc-exp-list">
                {filteredExpenses.slice(0, 12).map((e) => (
                  <div key={e.id} className="cc-exp-row">
                    <div>
                      <div className="cc-exp-top">
                        <span className={`cc-kind-tag ${e.paymentKind}`}>{PAYMENT_KIND_LABELS[e.paymentKind][lang]}</span>
                        <b>{EXPENSE_CATEGORY_LABELS[e.category][lang]}</b>
                        <span className="muted tiny">{e.vendor} · {e.date}</span>
                      </div>
                      {e.note && <div className="muted tiny">{e.note}</div>}
                    </div>
                    <div className="cc-exp-end">
                      <b>{fmtMoney(ledger.currency, e.amountLocal)}</b>
                      <button
                        type="button"
                        className="cc-del-mini"
                        aria-label="delete expense"
                        onClick={() => handleDeleteExpense(e.id)}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Multi-Vendor Material Comparison & Procurement Tracker */}
          <div className="soft-card" data-testid="cc-material-compare">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <strong className="small">
                🏪 {lang === "en" ? "Material Comparison & Procurement" : "主材多店比价与采购追踪"}
              </strong>
              <button
                type="button"
                className="btn-pill ghost small"
                onClick={() => setShowAddMat((v) => !v)}
              >
                {showAddMat ? "✕" : lang === "en" ? "+ Material" : "+ 新增比价"}
              </button>
            </div>

            {comparison.totalSavingsLocal > 0 && (
              <div className="cc-savings-pill">
                ✨ {lang === "en" ? "Saved vs highest quotes:" : "比价已省："} <b>{fmtMoney(ledger.currency, comparison.totalSavingsLocal)}</b>
              </div>
            )}

            {showAddMat && (
              <div className="cc-subform">
                <input
                  type="text"
                  value={newMatName}
                  onChange={(e) => setNewMatName(e.target.value)}
                  placeholder={lang === "en" ? "Material name (e.g. Living room porcelain tiles)" : "主材名称（如：客厅 750×1500 柔光砖）"}
                />
                <div className="cc-form-grid">
                  <select value={newMatCat} onChange={(e) => setNewMatCat(e.target.value as MaterialCategory)}>
                    {MATERIAL_CATEGORIES.map((mc) => (
                      <option key={mc} value={mc}>{MATERIAL_CATEGORY_LABELS[mc][lang]}</option>
                    ))}
                  </select>
                  <select value={newMatStage} onChange={(e) => setNewMatStage(e.target.value as ConstructionStageId)}>
                    {CONSTRUCTION_STAGE_IDS.map((sid) => {
                      const st = gantt.stages.find((x) => x.id === sid);
                      return <option key={sid} value={sid}>{st?.shortName[lang] ?? sid}</option>;
                    })}
                  </select>
                </div>
                <div className="row-between" style={{ gap: 6 }}>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={newMatLead}
                    onChange={(e) => setNewMatLead(e.target.value)}
                    placeholder="提前下单天数"
                    style={{ width: 110 }}
                  />
                  <button type="button" className="btn-pill primary small" onClick={handleAddMaterial}>
                    {lang === "en" ? "Create" : "创建比价项"}
                  </button>
                </div>
              </div>
            )}

            <div className="cc-mat-list">
              {comparison.items.map((item) => (
                <div key={item.id} className={`cc-mat-card${item.delayRisk === "urgent" ? " urgent" : ""}`} data-testid={`cc-mat-${item.id}`}>
                  <div className="row-between" style={{ gap: 6 }}>
                    <div>
                      <b className="small">{item.name}</b>
                      <div className="muted tiny">
                        {MATERIAL_CATEGORY_LABELS[item.category][lang]}
                        {item.linkedStageName ? ` · ${lang === "en" ? "For" : "关联"} ${item.linkedStageName[lang]}` : ""}
                        {item.orderDeadlineDate ? ` · ${lang === "en" ? "By" : "截止"} ${item.orderDeadlineDate.slice(5)}` : ""}
                      </div>
                    </div>
                    <select
                      className={`cc-proc-select ${item.status}`}
                      value={item.status}
                      aria-label="procurement status"
                      onChange={(e) => handleChangeMaterialStatus(item.id, e.target.value as ProcurementStatus)}
                    >
                      {PROCUREMENT_STATUSES.map((ps) => (
                        <option key={ps} value={ps}>{PROCUREMENT_STATUS_LABELS[ps][lang]}</option>
                      ))}
                    </select>
                  </div>

                  {item.delayMessage && (
                    <div className={`cc-delay-tag ${item.delayRisk}`}>
                      {item.delayRisk === "urgent" ? "🔴" : "🟠"} {item.delayMessage[lang]}
                    </div>
                  )}

                  <div className="cc-vendor-list">
                    {item.vendors.map((v) => (
                      <div key={v.id} className={`cc-vendor-row${v.isSelected ? " selected" : ""}`}>
                        <div className="cc-vendor-info">
                          <div>
                            <b>{v.brandModel}</b>
                            {v.isLowest && <span className="cc-low-badge">{lang === "en" ? "Lowest" : "最低价"}</span>}
                          </div>
                          <div className="muted tiny">
                            {v.shop} · {fmtMoney(ledger.currency, v.unitPriceLocal)}/{v.unit} × {v.qty}
                          </div>
                          {v.prosCons && <div className="muted tiny">{v.prosCons}</div>}
                        </div>
                        <div className="cc-vendor-end">
                          <b>{fmtMoney(ledger.currency, v.totalLocal)}</b>
                          <button
                            type="button"
                            className={`cc-pick-btn${v.isSelected ? " on" : ""}`}
                            data-testid={`cc-pick-vendor-${v.id}`}
                            onClick={() => handleSelectVendor(item.id, v.id)}
                          >
                            {v.isSelected ? (lang === "en" ? "✓ Picked" : "✓ 已选定") : (lang === "en" ? "Select" : "选定此家")}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {addingVendorFor === item.id ? (
                    <div className="cc-subform">
                      <div className="cc-form-grid">
                        <input type="text" value={vBrand} onChange={(e) => setVBrand(e.target.value)} placeholder={lang === "en" ? "Brand / Model" : "品牌型号"} />
                        <input type="text" value={vShop} onChange={(e) => setVShop(e.target.value)} placeholder={lang === "en" ? "Shop" : "门店/渠道"} />
                        <input type="number" value={vUnitPrice} onChange={(e) => setVUnitPrice(e.target.value)} placeholder={lang === "en" ? "Unit price" : "单价"} />
                        <input type="number" value={vQty} onChange={(e) => setVQty(e.target.value)} placeholder={lang === "en" ? "Qty" : "预计用量"} />
                      </div>
                      <div className="row-between" style={{ gap: 6 }}>
                        <input type="text" value={vUnit} onChange={(e) => setVUnit(e.target.value)} placeholder="单位" style={{ width: 64 }} />
                        <input type="text" value={vPros} onChange={(e) => setVPros(e.target.value)} placeholder={lang === "en" ? "Pros / Cons" : "优缺点备注"} style={{ flex: 1 }} />
                        <button type="button" className="btn-pill primary small" onClick={() => handleAddVendor(item.id)}>
                          {lang === "en" ? "Save" : "保存"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="cc-add-ven-link"
                      onClick={() => setAddingVendorFor(item.id)}
                    >
                      + {lang === "en" ? "Add candidate shop" : "添加对比店铺"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: ALL 14 INDOOR.TS CALCULATORS ==================== */}
      {subTab === "calculators" && (
        <div className="wb-drawer-section" data-testid="cc-tab-calculators">
          <div className="soft-card">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <strong className="small">
                🧮 {lang === "en" ? "14 Precision Indoor Material Calculators" : "14 项精细辅材算量器（直读当前户型）"}
              </strong>
              <span className="muted tiny">{CALCULATOR_IDS.length} {lang === "en" ? "tools" : "项"}</span>
            </div>

            <div className="cc-calc-chips" role="tablist">
              {CALCULATOR_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={calcId === id}
                  data-testid={`cc-calc-${id}`}
                  className={`cc-calc-chip${calcId === id ? " active" : ""}`}
                  onClick={() => setCalcId(id)}
                >
                  {CALCULATOR_LABELS[id][lang]}
                </button>
              ))}
            </div>

            {/* Live Parameter Controls */}
            <div className="cc-calc-params">
              {fp && fp.rooms.length > 0 && calcId !== "markup_contingency" && (
                <label className="cc-param">
                  <span>{lang === "en" ? "Scope" : "范围"}</span>
                  <select value={calcRoomId} onChange={(e) => setCalcRoomId(e.target.value)}>
                    <option value="all">{lang === "en" ? "Whole Home" : "全屋自动读取"}</option>
                    {fp.rooms.map((r) => (
                      <option key={r.id} value={r.id}>{r.name[lang]} ({r.area}㎡)</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="cc-param">
                <span>{lang === "en" ? "Ceiling H (m)" : "层高 (m)"}</span>
                <input
                  type="number"
                  step="0.05"
                  min={2.1}
                  max={4.5}
                  value={calcCeilingH}
                  onChange={(e) => setCalcCeilingH(Number(e.target.value) || 2.65)}
                />
              </label>
              {calcId === "paint" && (
                <>
                  <label className="cc-param">
                    <span>{lang === "en" ? "Coats" : "面漆遍数"}</span>
                    <input type="number" min={1} max={4} value={calcCoats} onChange={(e) => setCalcCoats(Number(e.target.value) || 2)} />
                  </label>
                  <label className="cc-param check">
                    <input type="checkbox" checked={calcPrimer} onChange={(e) => setCalcPrimer(e.target.checked)} />
                    <span>{lang === "en" ? "Primer" : "含底漆"}</span>
                  </label>
                  <label className="cc-param check">
                    <input type="checkbox" checked={calcCeiling} onChange={(e) => setCalcCeiling(e.target.checked)} />
                    <span>{lang === "en" ? "Ceiling" : "刷顶面"}</span>
                  </label>
                </>
              )}
              {(calcId === "tile_fast" || calcId === "laminate_flooring" || calcId === "hardwood_flooring" || calcId === "drywall_ceiling") && (
                <>
                  {calcId === "tile_fast" && (
                    <label className="cc-param">
                      <span>{lang === "en" ? "Pattern" : "铺贴方式"}</span>
                      <select value={calcPattern} onChange={(e) => setCalcPattern(e.target.value as FastTilePattern)}>
                        <option value="straight">{lang === "en" ? "Straight" : "正铺"}</option>
                        <option value="diagonal">{lang === "en" ? "Diagonal" : "斜铺"}</option>
                        <option value="herringbone">{lang === "en" ? "Herringbone" : "人字拼"}</option>
                      </select>
                    </label>
                  )}
                  <label className="cc-param">
                    <span>{lang === "en" ? "Waste %" : "损耗 %"}</span>
                    <input type="number" min={3} max={25} value={calcWaste} onChange={(e) => setCalcWaste(Number(e.target.value) || 10)} />
                  </label>
                </>
              )}
              {calcId === "waterproofing" && (
                <label className="cc-param">
                  <span>{lang === "en" ? "Shower Wall (m)" : "淋浴防水高 (m)"}</span>
                  <input type="number" step="0.1" min={1.2} max={2.6} value={calcShowerH} onChange={(e) => setCalcShowerH(Number(e.target.value) || 1.8)} />
                </label>
              )}
              {(calcId === "kitchen_remodel" || calcId === "bathroom_remodel") && (
                <label className="cc-param">
                  <span>{lang === "en" ? "Tier" : "档次"}</span>
                  <select value={calcTier} onChange={(e) => setCalcTier(e.target.value as RemodelTier)}>
                    <option value="economy">{lang === "en" ? "Economy" : "经济实用"}</option>
                    <option value="mid">{lang === "en" ? "Standard" : "标准品质"}</option>
                    <option value="premium">{lang === "en" ? "Premium" : "高端精装"}</option>
                  </select>
                </label>
              )}
              {calcId === "markup_contingency" && (
                <>
                  <label className="cc-param">
                    <span>{lang === "en" ? "Mgmt %" : "管理费 %"}</span>
                    <input type="number" min={0} max={25} value={calcOverhead} onChange={(e) => setCalcOverhead(Number(e.target.value) || 8)} />
                  </label>
                  <label className="cc-param">
                    <span>{lang === "en" ? "Contingency %" : "预备金 %"}</span>
                    <input type="number" min={5} max={25} value={calcContingency} onChange={(e) => setCalcContingency(Number(e.target.value) || 10)} />
                  </label>
                </>
              )}
            </div>
          </div>

          {/* Live Calculator Result Card */}
          <div className="soft-card cc-calc-result" data-testid="cc-calc-result">
            <div className="row-between">
              <div>
                <strong className="small">{calcResult.label[lang]}</strong>
                <div className="muted tiny">
                  {lang === "en" ? "Basis area:" : "算量基准面积："} {calcResult.basisAreaDisplay}
                </div>
              </div>
              <div className="cc-calc-total">
                <b>{fmtMoney(calcResult.costRange.currency, calcResult.costRange.low)}</b>
                <span>~ {fmtMoney(calcResult.costRange.currency, calcResult.costRange.high)}</span>
              </div>
            </div>

            <div className="cc-mat-lines">
              {calcResult.materials.map((line) => (
                <div key={line.code} className="cc-mat-line">
                  <div>
                    <b>{line.label[lang]}</b>
                    <span className="muted tiny">{line.displayQty}</span>
                  </div>
                  <span className="cc-line-price">
                    {fmtMoney(calcResult.currency, line.totalLow)}–{fmtMoney(calcResult.currency, line.totalHigh)}
                  </span>
                </div>
              ))}
            </div>

            {calcResult.explain.length > 0 && (
              <div className="cc-calc-explain">
                {calcResult.explain.map((ex, i) => (
                  <p key={i} className="muted tiny">{ex[lang]}</p>
                ))}
              </div>
            )}

            {calcResult.roomBreakdown && calcResult.roomBreakdown.length > 0 && (
              <div className="cc-room-chips">
                {calcResult.roomBreakdown.map((rb) => (
                  <span key={rb.roomId} className="cc-room-chip">
                    {rb.name[lang]} · {rb.areaDisplay}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
