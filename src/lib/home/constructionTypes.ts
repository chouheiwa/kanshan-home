// Construction Command Center shared browser-safe domain types.
import type { RenoPhase } from "./checklists";
import type { HouseStage } from "./renovationStages";
import type { I18n, RoomKind } from "./types";

export const CONSTRUCTION_STAGE_IDS = [
  "prep_protection",
  "demolition_masonry",
  "windows_hvac_order",
  "mep_rough_in",
  "heating_waterproof",
  "tiling_masonry",
  "carpentry_cabinet_measure",
  "painting_putty",
  "install_grout",
  "cleaning_handover",
  "soft_decor_install",
  "furniture_move_in",
] as const;
export type ConstructionStageId = (typeof CONSTRUCTION_STAGE_IDS)[number];

export const STAGE_STATUSES = [
  "not_started",
  "in_progress",
  "pending_inspection",
  "passed",
] as const;
export type StageStatus = (typeof STAGE_STATUSES)[number];

export const INSPECTION_CHECK_STATUSES = [
  "pending",
  "passed",
  "needs_fix",
  "na",
] as const;
export type InspectionCheckStatus = (typeof INSPECTION_CHECK_STATUSES)[number];

export const EXPENSE_CATEGORIES = [
  "demolition",
  "mep",
  "tiling_waterproof",
  "carpentry_paint",
  "windows_doors",
  "custom_cabinets",
  "sanitary_bath",
  "lighting_switches",
  "soft_decor",
  "appliances",
  "furniture",
  "design_supervision",
  "misc",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const PAYMENT_KINDS = [
  "deposit",
  "progress",
  "final",
  "change_order",
] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

export const PROCUREMENT_STATUSES = [
  "comparing",
  "deposit_paid",
  "awaiting_delivery",
  "installed",
] as const;
export type ProcurementStatus = (typeof PROCUREMENT_STATUSES)[number];

export const MATERIAL_CATEGORIES = [
  "tiles",
  "windows",
  "cabinets",
  "paint_putty",
  "wooden_doors",
  "sanitary",
  "flooring",
  "soft_decor",
  "appliances",
  "lighting",
  "other",
] as const;
export type MaterialCategory = (typeof MATERIAL_CATEGORIES)[number];

export type Stage3DLinkKind =
  | "overview"
  | "renovation"
  | "openings"
  | "mep_xray"
  | "waterproof_heating"
  | "tiling"
  | "ceiling"
  | "walls_finish"
  | "cabinets"
  | "handover"
  | "soft_decor"
  | "furnish";

export type Stage3DLinkAction = {
  stageId: ConstructionStageId;
  kind: Stage3DLinkKind;
  houseStage?: HouseStage;
  label: I18n;
  xray?: boolean;
  cutaway?: boolean;
  openCabinetDoors?: boolean;
  mepSystems?: {
    power?: boolean;
    data?: boolean;
    cold?: boolean;
    hot?: boolean;
    drain?: boolean;
    heating?: boolean;
    hvac?: boolean;
  };
  roomKinds?: RoomKind[];
  focusRoomId?: string;
  accentColor: string;
};

export type StageScheduleOverride = {
  status: StageStatus;
  durationDays?: number;
  note?: string;
  updatedAt?: number;
};

export type ConstructionScheduleSettings = {
  /** Kickoff date YYYY-MM-DD */
  startDate: string;
  includeDemolition?: boolean;
  includeFloorHeating?: boolean;
  includeBalconyEnclosure?: boolean;
  stages: Partial<Record<ConstructionStageId, StageScheduleOverride>>;
};

export type InspectionItemRecord = {
  status: InspectionCheckStatus;
  note?: string;
  updatedAt?: number;
};

export type SiteInspectionPhoto = {
  id: string;
  phase: RenoPhase;
  caption: string;
  roomId?: string;
  mime: "image/jpeg" | "image/png" | "image/webp";
  bytes: number;
  createdAt: number;
  /** Optional inline preview URL used exclusively for read-only demo showcases */
  demoPreviewSvg?: string;
};

export type ConstructionInspectionState = {
  checks: Record<string, InspectionItemRecord>;
  photos: SiteInspectionPhoto[];
};

export type ExpenseEntry = {
  id: string;
  category: ExpenseCategory;
  amountLocal: number;
  paymentKind: PaymentKind;
  vendor: string;
  date: string; // YYYY-MM-DD
  note?: string;
  createdAt: number;
};

export type ConstructionLedgerState = {
  budgetOverrides?: Partial<Record<ExpenseCategory, number>>;
  expenses: ExpenseEntry[];
};

export type MaterialVendorOption = {
  id: string;
  brandModel: string;
  shop: string;
  unitPriceLocal: number;
  unit: string;
  qty: number;
  prosCons?: string;
};

export type MaterialCompareItem = {
  id: string;
  category: MaterialCategory;
  name: string;
  linkedStageId: ConstructionStageId;
  /** How many days before linkedStage start date the material must be ordered */
  leadDaysBeforeStage: number;
  status: ProcurementStatus;
  selectedVendorId?: string;
  vendors: MaterialVendorOption[];
  note?: string;
};

export type ConstructionMaterialsState = {
  items: MaterialCompareItem[];
};

export type ConstructionCommandState = {
  schedule?: ConstructionScheduleSettings;
  inspections?: ConstructionInspectionState;
  ledger?: ConstructionLedgerState;
  materials?: ConstructionMaterialsState;
};
