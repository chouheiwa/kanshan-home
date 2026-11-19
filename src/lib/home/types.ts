// 家装智能体的领域类型。长度单位一律是米（m），角度是度（0/90/180/270）。

export type Lang = "en" | "zh-Hant" | "ja";
export const LANGS: Lang[] = ["en", "zh-Hant", "ja"];
export type I18n = Record<Lang, string>;

export type Pt = { x: number; z: number };

export type Room = {
  id: string;
  name: I18n;
  kind: "bedroom" | "living" | "kitchen" | "bathroom" | "balcony" | "other";
  polygon: Pt[]; // 3D 世界坐标（与如视模型坐标一致）
  area: number; // ㎡
  importLabel?: string;
};

export type Door = { id: string; x: number; z: number; rad: number };

export type Floorplan = {
  id: string;
  name: I18n;
  blurb: I18n;
  market?: string; // 这套户型典型所在的市场
  source: string; // 数据来源说明
  rooms: Room[];
  doors: Door[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
};

export type Shape = "sofa" | "bed" | "table" | "chair" | "cabinet" | "wardrobe" | "desk" | "lamp" | "rug" | "shelf" | "nightstand";

export type CatalogItem = {
  id: string;
  category: string; // sofa / bed / dining_table ...
  shape: Shape;
  name: I18n;
  styles: string[]; // japandi / modern / nordic / industrial / classic
  w: number; // 宽（沿墙方向）
  d: number; // 深
  h: number;
  color: string; // 渲染用主色
  material: string;
  priceCny: number; // 出厂价（人民币）
  factory: string; // 产地工厂（示意）
  city: string; // 佛山顺德 / 中山古镇 / 东莞厚街 ...
  leadDays: number;
  cbm: number; // 包装体积（立方米），用于海运估算
  electric?: { voltages: string[]; plugSwap: boolean; certs: string[] }; // 带电产品
  wallAligned: boolean; // 是否靠墙摆放（床、柜、沙发）
  model?: string; // 写实模型（public/models/<id>，Poly Haven CC0）；没有则用程序化外形
};

export type Market = {
  code: string; // SG / MY / AU / JP / HK / US / AE
  name: I18n;
  currency: string;
  perCny: number; // 1 CNY = ? 当地货币（示意汇率）
  voltage: string;
  plug: string;
  electricCert: string; // 带电产品需要的当地认证
  dutyFurniture: number; // 家具进口关税（示意）
  dutyLighting: number;
  salesTax: number; // GST / VAT / 消费税
  shipPerCbmCny: number; // 拼箱海运 + 目的港清关派送（示意，人民币/立方米）
  fcl20Cny: number; // 20 尺整柜海运 + 目的港清关派送（示意，人民币/柜，约可装 28m³）
  shipDays: string;
};

export type Placement = {
  uid: string;
  itemId: string;
  roomId: string;
  x: number;
  z: number;
  rot: number; // 度
};

/** 一间房屋：户型、送货条件、水电点位属于房屋，同一间屋的所有方案共用。 */
export type Home = {
  id: string;
  createdAt: number;
  updatedAt?: number;
  name: string;
  market: string;
  awaitingFloorplan?: true;
  floorplanRevision?: number;
  floorplanId?: string;
  importedFloorplan?: ImportedFloorplan;
  access?: Access;
  utilityPoints?: UtilityPoint[];
};

/** 方案里跟房屋同步的字段（方案保留一份副本，智能体和预算直接读方案）。 */
export const HOME_FIELDS = ["market", "awaitingFloorplan", "floorplanRevision", "floorplanId", "importedFloorplan", "access", "utilityPoints"] as const;
export type HomeField = (typeof HOME_FIELDS)[number];

export type Design = {
  id: string;
  homeId?: string;
  title?: string;
  createdAt: number;
  updatedAt?: number;
  market: string;
  lang: Lang;
  awaitingFloorplan?: true;
  floorplanRevision?: number;
  floorplanId?: string; // 缺省 = 如视扫描户型（早期设计）
  importedFloorplan?: ImportedFloorplan;
  finishes?: Finishes;
  utilityPoints?: UtilityPoint[];
  access?: Access; // 入户门 / 电梯尺寸（米），用于大件能否进门的检查
  placements: Placement[];
  messages: ChatTurn[];
  notes: Evidence[]; // 智能体引用过的知乎经验
};

export type Access = { doorW: number; doorH: number; liftDoorW: number; liftDepth: number; liftH: number };
export const DEFAULT_ACCESS: Access = { doorW: 0.9, doorH: 2.1, liftDoorW: 0.9, liftDepth: 1.4, liftH: 2.2 };

export const RESULT_KINDS = ["design", "walls", "panorama", "panorama-image", "utilities", "upload"] as const;
export type ChatArtifact = { kind: (typeof RESULT_KINDS)[number]; revision: number; roomId?: string };
export type ChatTurn = { role: "user" | "assistant"; content: string; tools?: ToolTrace[]; artifacts?: ChatArtifact[] };
export type ToolTrace = { name: string; summary: string; ok: boolean };

export type Evidence = { query: string; quote: string; author: string; url: string; verified: boolean };

export type BudgetLine = { uid: string; itemId: string; name: string; cny: number; cbm: number; electric: boolean };
export type Budget = {
  market: string;
  currency: string;
  lines: BudgetLine[];
  goodsCny: number;
  shippingCny: number;
  freightMode: "LCL" | "FCL20";
  lclCny: number;
  fclCny: number;
  containers: number;
  dutyCny: number;
  taxCny: number;
  totalCny: number;
  totalLocal: number;
  cbm: number;
  leadDays: number;
  shipDays: string;
};

export type ComplianceIssue = { uid: string; itemId: string; level: "warn" | "risk"; kind: "electric" | "access"; message: I18n };

export type AgentEvent =
  | { type: "tool"; name: string; summary: string; ok: boolean }
  | { type: "design"; design: Design; budget?: Budget; compliance?: ComplianceIssue[] }
  | { type: "artifact"; artifact: ChatArtifact }
  | { type: "text"; content: string }
  | { type: "done" }
  | { type: "error"; message: string };

export type WallClue = { a: Pt; b: Pt; reason: "label" | "thick" };
export type ImportedFloorplan = Floorplan & { format: "png" | "dxf" | "dwg"; wallClues: WallClue[] };
export type Finishes = { wallColor: string; wallpaper: "plain" | "linen" | "stripe"; floor: "oak" | "walnut" | "tile" };
export const UTILITY_KINDS = ["panel", "supply", "stack", "power", "water", "drain"] as const;
export type UtilityPoint = Pt & { kind: (typeof UTILITY_KINDS)[number] };
