// 家装智能体的领域类型。长度单位一律是米（m），角度是度（0/90/180/270）。

export type Lang = "en" | "zh-Hans" | "zh-Hant" | "ja";
export const LANGS: Lang[] = ["en", "zh-Hans", "zh-Hant", "ja"];
export type I18n = Record<Lang, string>;

export type Pt = { x: number; z: number };

export const ROOM_KIND_VALUES = [
  "bedroom",
  "living",
  "kitchen",
  "bathroom",
  "balcony",
  "basement",
  "courtyard",
  "garage",
  "void",
  "stairwell",
  "terrace",
  "laundry",
  "study",
  "dining",
  "genkan",
  "washitsu",
  "other",
] as const;
export type RoomKind = (typeof ROOM_KIND_VALUES)[number];

export type Room = {
  id: string;
  name: I18n;
  kind: RoomKind;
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
  wallClues?: WallClue[];
};

export type Shape = "sofa" | "bed" | "table" | "chair" | "cabinet" | "wardrobe" | "desk" | "lamp" | "rug" | "shelf" | "nightstand" | "cushion";

export type CatalogItem = {
  id: string;
  category: string; // sofa / bed / dining_table ...
  shape: Shape;
  name: I18n;
  styles: string[]; // japandi / modern / nordic / industrial / classic / luxe / tropical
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
  mattress?: [number, number]; // 床：按哪种床垫尺寸做的内框（宽×长，厘米）
  seats?: number; // 沙发、餐桌、地坐矮桌：能坐几个人
  seatsMax?: number; // 可延伸餐桌拉开后能坐几个人
  pairs?: number; // 鞋柜：能放几双鞋
  seatH?: number; // 坐面高度（米）：沙发、椅子；床是铺好常规床垫后的睡面高度（长者起身、上下床用）
  arms?: boolean; // 有扶手（长者起身借力）
  sleeps?: number; // 床能睡几个人；缺省按床宽（1.35 米以上两人）。婴儿床写 1
  infant?: boolean; // 婴儿床：只给婴儿睡，不算大人床位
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
  fcl40Cny: number; // 40 尺高柜（示意，人民币/柜，家具约可装 60m³）
  shipDays: string;
  clearDays: number; // 到港后清关 + 派送的天数（示意）
  assemblyCny: number; // 上门安装，每件拆装家具（示意，折合人民币）
  retail: [number, number]; // 本地同类零售价 ≈ 出厂价 × 倍数（低、高），示意
  humid: boolean; // 全年湿热
  beds: { name: string; w: number; l: number }[]; // 当地常见床垫尺寸（厘米）
};

export type Placement = {
  uid: string;
  itemId: string;
  roomId: string;
  x: number;
  z: number;
  rot: number; // 度
  /** Multi-story floor level index (-1 = B1, 0 = 1F, 1 = 2F, 2 = 3F). Defaults to 0 when omitted. */
  levelIndex?: number;
  /**
   * 家具卖场尺码模拟器：用户为这一件家具改过的尺码（米）。缺省 = 按目录原尺（CatalogItem.w/d/h）摆放；
   * 存在时 3D/2D 渲染与房间匹配度计算都按这个尺码走。h 缺省 = 保持目录高度。
   */
  customSize?: { w: number; d: number; h?: number };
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
  moveIn?: string; // 计划入住日 YYYY-MM-DD（拿钥匙 / 交房后）
  project?: string; // 楼盘 / BTO 项目名，用于同项目拼柜
  estateId?: string; // 选了楼盘注册表里的楼盘（estates.ts）
  electric?: ElectricSettings; // 电路设计的需求单和房屋条件
  units?: Units; // 尺寸单位；缺省按市场（美国用英制）
  household?: Household; // 家庭画像：几口人、宴客、地坐、祈祷、鞋子、做饭习惯
  north?: number; // 指北针：户型图上北方相对「图的正上方」顺时针转了多少度（0–359）；缺省 = 没设置，按上北显示
  renovationStatus?: RenovationStatus; // 中国大陆房屋现状：毛坯房 / 精装微改 / 二手老房翻新
  climateZone?: ClimateZone; // 中国大陆所在气候区：南方梅雨回南天 / 北方供暖干燥 / 温和气候
  ownerSid?: string; // 匿名沙盒访客会话 ID（SANDBOX_MODE=1 时用于隔离）
  userId?: string; // 登录账号归属 ID（users.id，支持登录用户与匿名访客双通道隔离）
  isDemo?: boolean; // 官方示范屋（所有访客可见，可一键复制为自己的方案）
};

/** 中国大陆房屋现状：毛坯房 / 精装微改 / 二手老房翻新 */
export const RENOVATION_STATUSES = ["rough", "semi_fitted", "resale"] as const;
export type RenovationStatus = (typeof RENOVATION_STATUSES)[number];

/** 中国大陆气候区：南方梅雨回南天 / 北方集中供暖干燥 / 温和气候 */
export const CLIMATE_ZONES = ["south_humid", "north_dry", "temperate"] as const;
export type ClimateZone = (typeof CLIMATE_ZONES)[number];

/** 尺寸单位：公制（厘米 / 米）或英制（英寸 / 英尺） */
export const UNIT_SYSTEMS = ["metric", "imperial"] as const;
export type Units = (typeof UNIT_SYSTEMS)[number];

/** 家庭成员：只记年龄段、行动能力、是否住家帮佣、睡哪间房；不记姓名、民族或宗教 */
export const MEMBER_AGES = ["infant", "child", "teen", "adult", "senior"] as const; // 0–2 / 3–12 / 13–17 / 18–64 / 65+
export type MemberAge = (typeof MEMBER_AGES)[number];
export const MOBILITY = ["walker", "wheelchair"] as const; // 缺省 = 行动自如
export type Mobility = (typeof MOBILITY)[number];
export type Member = {
  id: string;
  age: MemberAge;
  mobility?: Mobility;
  helper?: boolean; // 住家帮佣（外佣）
  roomId?: string; // 睡哪间房（可不填）
};

/** 家庭画像：只记生活习惯，不记民族或宗教身份。规则见 household.ts */
export type Household = {
  members?: Member[]; // 家庭成员；填了以后常住人数 = 成员数
  cats?: number;
  dogs?: number;
  people?: number; // 常住人数（没填成员时用）
  guests?: number; // 宴客时同桌最多几人（0 = 很少在家请客）
  floorSeating?: boolean; // 习惯席地而坐（地垫、矮桌）
  prayerSpace?: boolean; // 需要一块固定的礼拜 / 祈祷空地
  altar?: boolean; // 需要神台 / 佛龛 / 祈祷柜
  shoes?: number; // 全家鞋子大约几双
  heavyCooking?: boolean; // 常爆炒、油炸、煮咖喱，油烟重
};

/** 属于房屋的字段：只存在房屋里，读方案时由 store.ts 合并进来，写方案时改到的写回房屋。 */
export const HOME_FIELDS = ["market", "awaitingFloorplan", "floorplanRevision", "floorplanId", "importedFloorplan", "access", "utilityPoints", "moveIn", "project", "estateId", "electric", "units", "household", "north", "renovationStatus", "climateZone"] as const;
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
  surfaceFinishes?: import("./surfaceBrush").SurfaceFinishesState; // Item #168: Single-surface wall & floor Material Brush / Eyedropper overrides
  tiling?: import("./tiling/types").TilingSettings;
  cabinets?: import("./cabinet/types").CabinetSettings; // Stage 3
  ceilingWall?: import("./ceilingWall/types").CeilingWallSettings; // Stage 5
  lighting?: import("./lighting/types").LightingSettings; // Stage 6
  themeMeta?: import("./themes/types").ThemeMetadata; // Stage 7
  openings?: import("./openings/types").OpeningsSettings; // Stage 8
  levels?: import("./levels/types").LevelsSettings; // Stage 8
  customAssets?: import("./customAssets").CustomAssetsState; // Stage 9
  renovation?: import("./renovation/types").RenovationSettings; // Stage 11
  kidsRoom?: import("./kidsRoom").KidsRoomSettings; // Growable Kids Room 3D Engine
  petHome?: import("./petHome").PetHomeSettings; // Item #165: 3D Pet-Friendly Home Engine (Powered / Unpowered dual mode)
  wholeHomeSafety?: import("./wholeHomeChildSafety").WholeHomeSafetyState; // Item #161 Whole-Home Child Safety & Low-VOC Checklist
  airQuality?: import("./airQuality").AirQualitySettings; // Item #161 Post-Completion HCHO/TVOC Per-Room Air Quality Ledger
  construction?: import("./constructionTypes").ConstructionCommandState; // Construction Command Center
  cameraBookmarks?: import("./cameraPresets").CameraBookmark[]; // Item #170: 3D Multi-Camera Bookmarks & Keyframe Tour Presets
  utilityPoints?: UtilityPoint[];
  access?: Access; // 入户门 / 电梯尺寸（米），用于大件能否进门的检查
  moveIn?: string;
  project?: string;
  estateId?: string;
  electric?: ElectricSettings;
  units?: Units;
  household?: Household;
  north?: number;
  renovationStatus?: RenovationStatus;
  climateZone?: ClimateZone;
  placements: Placement[];
  messages: ChatTurn[];
  notes: Evidence[]; // 智能体引用过的知乎经验
  quotes?: FactoryQuote[]; // 工厂回价
  renoQuotes?: import("./renoQuote").RenoQuote[]; // 本地装修公司报价（最新在前，最多 3 份）
  freightQuotes?: import("./freightQuote").FreightQuote[]; // 货代 / 集运仓海运报价（最新在前，最多 3 份）
  order?: Partial<Record<OrderStage, string>>; // 订单进度：节点 → 完成日期
  feedback?: Record<string, ItemFeedback>; // 家人对每件家具的 👍/👎 和留言（按 itemId，分享页提交）
  gallery?: { sharedAt: number }; // 自愿把效果图匿名分享到同楼盘社群画廊
};

/** 家人反馈：匿名计数 + 留言。投票按浏览器去重（界面层），服务端只计数。 */
export type ItemFeedback = { up: number; down: number; comments: { text: string; at: number }[] };

/** 工厂按询价单回的报价（在线填写或粘贴微信回复后解析） */
export type TaxMode = "ex_tax" | "vat13"; // 出厂未税价（小单拼箱常见）/ 含 13% 增值税专票
export type QuoteExtras = {
  cratingCny?: number; // 打木架 / 出口加固包装费
  customCny?: number; // 非标改尺 / 换面料 / 改插头认证费
  deliveryCny?: number; // 工厂送至广州/佛山集货仓短驳运费
};
export type QuoteLine = { itemId: string; unitCny: number; moq?: number };
export type FactoryQuote = {
  rfqNo: string;
  factory: string;
  createdAt: number;
  source: "form" | "text";
  lines: QuoteLine[];
  taxMode?: TaxMode;
  extras?: QuoteExtras;
  leadDays?: number;
  deposit?: number; // 定金比例 0–1
  payment?: string;
  packaging?: string;
  certs?: string;
  ecoGrade?: "ENF" | "F4_STAR" | "CARB_P2" | "E0";
  ecoReportNo?: string;
  validDays?: number;
  totalCny?: number; // 工厂自己写的合计（用来核对）
  notes?: string;
  accepted?: boolean; // 采用后，到岸价按这份报价计算
  revision?: number; // 修订版次（首次提交为 1，修订递增）
  needsReconfirm?: boolean; // 已采用报价被工厂修订后标记，提醒业主重新核对采用
};

/** 询价单签发 / 报价时的规格快照，防止业主后续改动方案导致工厂单据悄悄漂移 */
export type RfqSnapshotLine = {
  id: string;
  nameCN: string;
  qty: number;
  target: number;
  size: string;
  material: string;
  color: string;
  specs: string[];
  levelIndex?: number;
  floorCode?: string;
  packingMark?: string;
  packingMarks?: string[];
  customSizeNote?: string;
};
export type RfqSnapshot = {
  no: string;
  factory: string;
  city: string;
  market: string;
  leadDays: number;
  lines: RfqSnapshotLine[];
  requirements: string[];
  capturedAt: number;
};

/** 工厂常用回价条款模板（跨单一键套用） */
export type FactoryTemplate = {
  taxMode?: TaxMode;
  deposit?: number; // 百分比 0–100
  packaging?: string;
  certs?: string;
  ecoGrade?: "ENF" | "F4_STAR" | "CARB_P2" | "E0";
  ecoReportNo?: string;
  validDays?: number;
  notes?: string;
};

export const ORDER_STAGES = ["rfq_sent", "quoted", "deposit", "production", "qc", "warehouse", "shipped", "arrived", "delivered"] as const;
export type OrderStage = (typeof ORDER_STAGES)[number];

export type Access = { doorW: number; doorH: number; liftDoorW: number; liftDepth: number; liftH: number };
export const DEFAULT_ACCESS: Access = { doorW: 0.9, doorH: 2.1, liftDoorW: 0.9, liftDepth: 1.4, liftH: 2.2 };

// Stage 2 + Stage 3 + Stage 5 + Stage 6 + Stage 7 + Stage 8 + Stage 11 chat artifact kinds
export const RESULT_KINDS = ["design", "walls", "panorama", "panorama-image", "utilities", "electrical", "plumbing", "tiling", "heating", "cabinets", "ceiling_wall", "lighting", "themes", "openings", "renovation", "upload"] as const;
export type ChatArtifact = { kind: (typeof RESULT_KINDS)[number]; revision: number; roomId?: string };
export type ChatTurn = { role: "user" | "assistant"; content: string; tools?: ToolTrace[]; artifacts?: ChatArtifact[]; rooms?: string[] }; // rooms：这一轮只改哪些房间（缺省 = 全屋）
export type ToolTrace = { name: string; summary: string; ok: boolean };

export type Evidence = { query: string; quote: string; author: string; badge?: string; votes?: number; url: string; verified: boolean; stance?: "pro" | "con"; decision?: string };

export type BudgetLine = { uid: string; itemId: string; name: string; cny: number; cbm: number; electric: boolean; quoted: boolean };
export type Budget = {
  market: string;
  currency: string;
  lines: BudgetLine[];
  goodsCny: number;
  originCny: number; // 工厂到集货仓拖车 + 出口报关
  shippingCny: number;
  freightMode: "LCL" | "FCL";
  lclCny: number;
  fclCny: number;
  containers: number;
  fcl20: number; // 整柜方案里 20 尺柜的数量
  fcl40: number; // 40 尺高柜的数量
  fill: number; // 整柜装载率 0–1（拼箱时为 20 尺柜的装载率，供凑柜参考）
  breakEvenCbm: number; // 超过这个体积，整柜比拼箱便宜
  insuranceCny: number;
  dutyCny: number;
  taxCny: number;
  assemblyCny: number;
  assemblyItems: number;
  totalCny: number;
  totalLocal: number;
  lowLocal: number; // 区间：报价、运价、汇率的波动
  highLocal: number;
  confidence: "sample" | "partial" | "quoted"; // 示意价 / 部分已报价 / 全部按工厂报价
  quotedItems: number;
  retailLowLocal: number; // 本地同类零售参考
  retailHighLocal: number;
  savingLocal: number; // 相对本地零售中位数节省
  savingPct: number;
  cbm: number;
  leadDays: number;
  shipDays: string;
};

export type ComplianceKind = "electric" | "access" | "size" | "climate" | "quarantine" | "fragile" | "local" | "household";
export type ComplianceIssue = { uid: string; itemId: string; level: "info" | "warn" | "risk"; kind: ComplianceKind; message: I18n };

export type AgentEvent =
  | { type: "tool"; name: string; summary: string; ok: boolean }
  | { type: "design"; design: Design; budget?: Budget; compliance?: ComplianceIssue[] }
  | { type: "artifact"; artifact: ChatArtifact }
  | { type: "delta"; content: string }
  | { type: "text"; content: string }
  | { type: "done" }
  | { type: "error"; message: string };

export const WALL_CLUE_REASONS = ["solid_fill", "label", "thick", "shelter", "counterweight"] as const;
export type WallClueReason = (typeof WALL_CLUE_REASONS)[number];
export type WallClue = { a: Pt; b: Pt; reason: WallClueReason };
export type RecognitionEngine = "vision_ai" | "cv_enhanced" | "cv_vlm_hybrid" | "cad" | "manual";
export type RecognitionConfidence = "high" | "medium" | "low";
export type FloorplanZone = "indoor" | "outdoor";
export type FloorplanQualityIssueCode =
  | "isolated_room"
  | "disconnected_components"
  | "orphan_wall_clues"
  | "duplicate_kitchen"
  | "oversized_bathroom"
  | "low_bbox_fill"
  | "cv_bounds_mismatch"
  | "cv_fallback_used";
export type FloorplanQualityIssue = {
  code: FloorplanQualityIssueCode;
  severity: "warn" | "error";
  message: I18n;
  roomIds?: string[];
};
export type FloorplanSourceImageAsset = {
  id: string;
  mime: "image/jpeg" | "image/png" | "image/webp";
  width?: number;
  height?: number;
};
export type ExcludedOutdoorZone = {
  name: string;
  kind: RoomKind;
  area: number;
  room: Room;
};
export type RecognitionMeta = {
  engine: RecognitionEngine;
  confidence: RecognitionConfidence;
  /** Normalized [0..1] bounding box of the recognized plan within the original uploaded image, for pixel-aligned underlay */
  sourceCrop?: { x: number; y: number; w: number; h: number };
  /** Floor area printed on the drawing itself if detected by VLM */
  detectedAreaM2?: number;
  /** Optional diagnostic or low-confidence guidance message */
  note?: string;
  /** Vision model identifier when engine === "vision_ai" or "cv_vlm_hybrid" */
  model?: string;
  /** Structured topology & semantic quality warnings computed deterministically after stitching */
  issues?: FloorplanQualityIssue[];
  /** Number of 4-connected room components via shared walls (1 = fully connected apartment) */
  connectedComponents?: number;
  /** Room IDs detached from the main connected floorplan graph */
  isolatedRoomIds?: string[];
  /** Count of raw VLM wall clues that failed to snap to any room wall (strong missed-room signal) */
  orphanWallCluesCount?: number;
  /** Ratio of summed room area to outer bounding box area (0..1) */
  bboxFillRatio?: number;
  /** Persisted compressed original floorplan underlay image metadata (streamed via /api/designs/[id]/floorplan-image) */
  sourceImageAsset?: FloorplanSourceImageAsset;
  /** True when this floorplan originated from a user-uploaded drawing/CAD (gates Recognition Correction Mode) */
  fromUpload?: boolean;
  /** Outdoor zones (courtyards, gardens, lawns, terraces, public corridors) auto-filtered out by default */
  excludedOutdoor?: ExcludedOutdoorZone[];
  /** Doors strictly on excluded outdoor perimeters, preserved for optional user restoration */
  excludedOutdoorDoors?: Pt[];
};
export type ImportedFloorplan = Floorplan & {
  format: "png" | "jpg" | "webp" | "dxf" | "dwg" | "pdf";
  wallClues: WallClue[];
  scaleProvenance?: import("./takeoff/scale").ScaleProvenance;
  recognition?: RecognitionMeta;
};
export type Finishes = { wallColor: string; wallpaper: "plain" | "linen" | "stripe"; floor: "oak" | "walnut" | "tile" };
export const UTILITY_KINDS = ["panel", "supply", "stack", "network", "ac_outdoor", "ufh_manifold", "power", "water", "drain"] as const;
export type UtilityPoint = Pt & { kind: (typeof UTILITY_KINDS)[number]; levelIndex?: number };

// ---------- 电路与水路设计（docs/electrical.md） ----------
export const SMART_LEVELS = ["none", "ready", "wireless", "wired"] as const;
export const SMART_PROTOCOLS = ["wifi", "zigbee", "matter"] as const;
export const AC_TYPES = ["split", "multi", "ducted"] as const;
export const WATER_HEATERS = ["storage", "instant", "gas", "none"] as const;
export const KITCHEN_APPLIANCES = ["hob", "oven", "dishwasher", "purifier", "disposer"] as const;
export const LAUNDRY_APPLIANCES = ["washer", "dryer", "rack"] as const;
export const INSTALL_METHODS = ["concealed", "trunking", "ceilingVoid"] as const;
export const ROUTING_MODES = ["water_top_elec_floor", "all_top", "point_to_point"] as const;
export type RoutingMode = (typeof ROUTING_MODES)[number];
export const WIFI_TOPOLOGIES = ["single_router", "wired_mesh", "ac_poe_ap", "fttr"] as const;
export type WifiTopology = (typeof WIFI_TOPOLOGIES)[number];
export const MEP_REGION_CODES = ["CN", "HK", "MO", "SG", "JP", "US", "AU"] as const;
export type MepRegionCode = (typeof MEP_REGION_CODES)[number];
export type KitchenAppliance = (typeof KITCHEN_APPLIANCES)[number];
export type LaundryAppliance = (typeof LAUNDRY_APPLIANCES)[number];

/** 电路需求单 + 房屋条件。房间相关的字段（空调房间、防空房）换户型时清掉。 */
export type ElectricSettings = {
  smartLevel: (typeof SMART_LEVELS)[number]; // none 传统；ready 预留；wireless 无线全屋智能（含 AP 覆盖）；wired 有线总线（需专业深化）
  waterHeater: (typeof WATER_HEATERS)[number];
  kitchen: KitchenAppliance[];
  laundry: LaundryAppliance[];
  install: (typeof INSTALL_METHODS)[number]; // 暗埋 / 明线槽 / 吊顶内
  routingMode?: RoutingMode; // 走线工艺：水走顶电走地 / 横平竖直全走顶 / 活线大弯点对点
  wifiTopology?: WifiTopology; // 全屋组网方案：单主路由 / 有线 Mesh / AC+PoE AP / FTTR 全光
  mepStandard?: MepRegionCode; // 可选：手动覆盖执行水电规范（CN/HK/MO/SG/JP/US/AU），缺省自动按房屋地区匹配
  acType?: (typeof AC_TYPES)[number]; // split 分体；multi 一拖多（System 3/4）；ducted 风管机
  protocol?: (typeof SMART_PROTOCOLS)[number]; // 无线智能协议（wifi / zigbee / matter）
  acRooms?: string[]; // 装空调的房间；缺省 = 全部卧室和客厅
  ceilingH?: number; // 层高（米），缺省 2.6
  floorRaiseMm?: number; // 湿区可接受的地面抬高（毫米），缺省 80，用于排水坡度校验
  panelWays?: number; // 配电箱空余开关位
  mainA?: number; // 总开关额定电流（安）
  shelterRoomId?: string; // 新加坡组屋防空房：不钻孔、不走线、不加点位
  heating?: import("./heating/types").HeatingSettings; // Stage 2: optional underfloor heating settings
  /** Item #160: Zero-cold-water hot recirculation loop (paired with gas water heater) */
  zeroColdWater?: boolean;
  /** Item #160: User-added manual MEP points (electrical, data, plumbing, gas, robot dock) */
  manualPoints?: import("./electric/manualTypes").ManualMepPoint[];
  /** Item #160: Per-point height (mm), wall offset (cm), label & note overrides */
  pointOverrides?: Record<string, import("./electric/manualTypes").PointOverride>;
  /** Item #160: Auto-generated point IDs hidden/deleted by the user */
  hiddenAutoPointIds?: string[];
  /** Item #160: Dual-way / three-way switch control groups */
  switchGroups?: import("./electric/manualTypes").MultiWaySwitchGroup[];
  /** Item #160: Central AC & whole-home ERV fresh-air settings */
  hvac?: import("./hvac/types").HvacSettings;
};
