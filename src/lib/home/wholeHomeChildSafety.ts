// Item #161 Wave 3: Whole-Home Child Safety 3D Audit Engine & Low-VOC Eco-Auxiliary Material Checklist.
// Scans every room (living, dining, balcony, kitchen, bathroom, entryway, bedrooms) and generates deterministic
// 3D world-space focus targets for smooth camera fly-to + pulsing 3D safety beacons.
import type { CabinetSettings } from "./cabinet/types";
import { findItem } from "./catalog";
import { tr } from "./electric/labels";
import { roomInterior, windowFor } from "./geometry";
import type { KidsSafetyStatus } from "./kidsRoom";
import type { TilingSettings } from "./tiling/types";
import type { Floorplan, I18n, Placement, Room } from "./types";

export const ECO_MATERIAL_IDS = [
  "enf_boards",
  "zero_voc_putty_paint",
  "ms_mildew_sealant",
  "polyurea_grout",
  "formaldehyde_free_glue",
] as const;
export type EcoMaterialId = (typeof ECO_MATERIAL_IDS)[number];

export type EcoMaterialItem = {
  id: EcoMaterialId;
  label: I18n;
  spec: I18n;
  tip: I18n;
  weight: number;
};

export const ECO_MATERIAL_CATALOG: EcoMaterialItem[] = [
  {
    id: "enf_boards",
    label: tr("ENF-Grade Formaldehyde-Free Boards", "ENF 级板材（无醛添加）", "ENF 級板材（無醛添加）", "ENF級無ホルムアルデヒド板材"),
    spec: tr("GB/T 39600 ENF ≤ 0.025 mg/m³", "国标 GB/T 39600 ENF ≤ 0.025 mg/m³", "國標 ENF ≤ 0.025 mg/m³", "GB/T 39600 ENF ≤ 0.025 mg/m³"),
    tip: tr("Verify PUR/laser edge-banding on all 4 sides of wardrobe & kids' room panels.", "全屋定制衣柜/餐边柜与儿童房板材须四面 PUR 或激光封边，锁住基材释放。", "全屋訂造櫃須四面 PUR 封邊。", "収納パネルは四方PURまたはレーザーエッジ仕上げを確認。"),
    weight: 28,
  },
  {
    id: "zero_voc_putty_paint",
    label: tr("Zero-HCHO Putty & French A+ Kids' Paint", "净味零甲醛耐水腻子 + 法国 A+/十环儿童乳胶漆", "淨味零甲醛耐水膩子 + 法國 A+ 兒童漆", "低VOC耐水パテ＋フランスA+認証塗料"),
    spec: tr("French A+ / China Environmental Label · VOC < 10 g/L", "法国 A+ / 中国十环认证 · 耐擦洗 I 级", "法國 A+ / 十環認證 · 耐擦洗", "フランスA+・耐洗浄クラス1"),
    tip: tr("Strictly ban adding 801/108 glue into wall putty; demand pre-mixed water-resistant putty bags.", "批腻子严禁工人现场兑入 801/108 建筑胶水，须使用成品袋装耐水腻子粉。", "批膩子嚴禁兌入 801/108 建築膠水。", "パテ施工時の建築糊混入を厳禁し、既調合耐水パテを指定。"),
    weight: 24,
  },
  {
    id: "ms_mildew_sealant",
    label: tr("MS-Polymer Anti-Mildew Sealant (Zero-Acid)", "MS 改性硅烷防霉玻璃胶（厨卫/踢脚线）", "MS 改性矽烷防霉玻璃膠", "MS変成シリコーン防カビシーリング"),
    spec: tr("Level-0 Anti-Mildew · Neutral Zero-Odor · Low VOC", "0 级防霉 · 中性无刺鼻酸味 · 极低 VOC", "0 級防霉 · 無刺鼻氣味", "防カビ0級・低臭低VOC"),
    tip: tr("Use MS sealant around kitchen sinks, bath vanities, toilets, and skirting instead of cheap acidic silicone.", "水槽、浴室柜、马桶边与门套踢脚线全部自带 MS 防霉胶，杜绝劣质酸性玻璃胶发黑刺鼻。", "水槽、浴室櫃及踢腳線全屋自備 MS 防霉膠。", "水回り・巾木は安価な酢酸系ではなくMS防カビシーリングを指定。"),
    weight: 16,
  },
  {
    id: "polyurea_grout",
    label: tr("Hydrogenated Epoxy / Polyurea Tile Grout", "氢化环氧 / 纯聚脲美缝剂", "氫化環氧 / 純聚脲美縫劑", "ポリウレア系タイル目地材"),
    spec: tr("Zero Nonylphenol · Zero Benzene · Anti-Yellowing", "不含壬基酚/苯系物 · 阳台浅色不黄变", "無壬基酚/苯系物 · 耐黃變", "ノニルフェノール・ベンゼンフリー"),
    tip: tr("Choose pure polyurea (aspartic) grout in balconies & sunny living rooms so light-colored joints stay crisp and odor-free.", "阳光直射的阳台/客餐厅浅色砖选纯聚脲美缝，无壬基酚异味且耐晒不发黄。", "淺色磚與陽台選純聚脲美縫耐曬不黃變。", "日当たりの良い空間は耐黄変ポリウレア目地で無臭・長持ち。"),
    weight: 16,
  },
  {
    id: "formaldehyde_free_glue",
    label: tr("Formaldehyde-Free Wood & Tile Adhesive", "无醛白乳胶 / 环保瓷砖背胶与木地板胶", "無醛白乳膠 / 環保瓷磚膠", "ホルムアルデヒドフリー木工・タイル接着剤"),
    spec: tr("GB 18583-2008 Water-Based · Zero 801/108 Glue", "GB 18583 环保水性胶 · 严禁 801/108 胶", "GB 18583 水性環保膠", "GB 18583 水性環境配慮接着剤"),
    tip: tr("Require unopened brand-sealed adhesives for wood feature walls, door frames, and large-format tiles.", "木饰面背景墙、门套发泡胶、大砖瓷砖胶与石膏线黏结粉全部查验原厂防伪与环保报告。", "木飾面與瓷磚膠查驗原廠環保檢測報告。", "木壁材・大判タイル用接着剤はすべて水性低VOC正規品を現場確認。"),
    weight: 16,
  },
];

export const WHOLE_HOME_SAFETY_CHECK_IDS = [
  "high_rise_window_guard",
  "door_pinch_guard_stopper",
  "sharp_corner_drawer_lock",
  "bath_antislip_thermostatic",
  "kitchen_gate_hob_lock",
  "eco_low_voc_materials",
] as const;
export type WholeHomeSafetyCheckId = (typeof WHOLE_HOME_SAFETY_CHECK_IDS)[number];

/** Persisted per-design whole-home child safety & eco-material checklist state (Design.wholeHomeSafety). */
export type WholeHomeSafetyState = {
  ecoMaterialsChecked: EcoMaterialId[];
  acknowledgedCheckIds?: WholeHomeSafetyCheckId[];
  updatedAt?: number;
};

export type WholeHomeSafetyCheck = {
  id: WholeHomeSafetyCheckId;
  roomId: string;
  roomName: I18n;
  status: KidsSafetyStatus;
  title: I18n;
  summary: I18n;
  detail: I18n;
  standardRef: string;
  itemCount: number;
  estimatedCny: number;
  acknowledged: boolean;
  focus3D: { x: number; y: number; z: number; distance: number; radius: number };
};

export type WholeHomeSafetyReport = {
  score: number;
  ecoMaterialScore: number;
  ecoCheckedCount: number;
  ecoTotalCount: number;
  gradeLabel: I18n;
  counts: { pass: number; warn: number; risk: number };
  totalEstimatedCny: number;
  checks: WholeHomeSafetyCheck[];
};

export function defaultWholeHomeSafetyState(cabinets?: CabinetSettings): WholeHomeSafetyState {
  const hasEnf = Boolean(
    cabinets?.items?.length &&
      cabinets.items.every((c) => c.material === "enf_particle" || c.material === "plywood_multi" || c.material === "osb_enf" || c.material === "solid_oak"),
  );
  return {
    ecoMaterialsChecked: hasEnf ? ["enf_boards"] : [],
    acknowledgedCheckIds: [],
  };
}

export function mergeWholeHomeSafetyState(
  existing: WholeHomeSafetyState | undefined,
  raw: unknown,
): WholeHomeSafetyState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid whole-home safety configuration.");
  }
  const o = raw as Record<string, unknown>;
  const ecoValid = new Set<string>(ECO_MATERIAL_IDS);
  const chkValid = new Set<string>(WHOLE_HOME_SAFETY_CHECK_IDS);

  const ecoMaterialsChecked = Array.isArray(o.ecoMaterialsChecked)
    ? Array.from(
        new Set(o.ecoMaterialsChecked.filter((v): v is EcoMaterialId => typeof v === "string" && ecoValid.has(v))),
      )
    : (existing?.ecoMaterialsChecked ?? []);

  const acknowledgedCheckIds = Array.isArray(o.acknowledgedCheckIds)
    ? Array.from(
        new Set(
          o.acknowledgedCheckIds.filter(
            (v): v is WholeHomeSafetyCheckId => typeof v === "string" && chkValid.has(v),
          ),
        ),
      )
    : (existing?.acknowledgedCheckIds ?? []);

  return {
    ecoMaterialsChecked,
    acknowledgedCheckIds,
    updatedAt: Date.now(),
  };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function roomCenter(room: Room | undefined, fp: Floorplan): { x: number; z: number } {
  const target = room ?? fp.rooms[0];
  if (!target) return { x: 0, z: 0 };
  const c = roomInterior(target.polygon);
  return { x: r3(c.x), z: r3(c.z) };
}

/**
 * Deterministic 6-point whole-home child safety 3D audit scanning all rooms, doors, exterior windows,
 * furniture sharp corners, bathrooms, kitchen hazards, and low-VOC eco-auxiliary material compliance.
 */
export function auditWholeHomeChildSafety(input: {
  fp: Floorplan;
  placements?: Placement[];
  cabinets?: CabinetSettings;
  tiling?: TilingSettings;
  state?: WholeHomeSafetyState;
}): WholeHomeSafetyReport {
  const { fp, placements = [], cabinets, tiling } = input;
  const state = input.state ?? defaultWholeHomeSafetyState(cabinets);
  const ecoCheckedSet = new Set<EcoMaterialId>(state.ecoMaterialsChecked ?? []);
  const ackSet = new Set<WholeHomeSafetyCheckId>(state.acknowledgedCheckIds ?? []);

  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const balcony = fp.rooms.find((r) => r.kind === "balcony");
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen") ?? fp.rooms[0];
  const bath = fp.rooms.find((r) => r.kind === "bathroom") ?? fp.rooms[0];
  const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");

  const checks: WholeHomeSafetyCheck[] = [];

  // 1. High-rise window safety restrictors & invisible safety mesh (scan exterior windows + balcony sliding door)
  let windowCount = 0;
  let winTargetRoom: Room = balcony ?? bedrooms[0] ?? living;
  let winPt = roomCenter(winTargetRoom, fp);
  for (const r of fp.rooms) {
    const win = windowFor(r, fp);
    if (win) {
      windowCount += 1;
      if (r.id === winTargetRoom.id || (balcony && r.id === balcony.id)) {
        winTargetRoom = r;
        const c = roomInterior(r.polygon);
        const mx = (win.a.x + win.b.x) / 2;
        const mz = (win.a.z + win.b.z) / 2;
        // Pull 0.25m inward so 3D beacon stands cleanly inside the room at the window sill
        const dx = c.x - mx;
        const dz = c.z - mz;
        const len = Math.hypot(dx, dz) || 1;
        winPt = { x: r3(mx + (dx / len) * 0.28), z: r3(mz + (dz / len) * 0.28) };
      }
    }
  }
  const effectiveWindowCount = Math.max(1, windowCount + (balcony ? 1 : 0));
  const winAck = ackSet.has("high_rise_window_guard");
  checks.push({
    id: "high_rise_window_guard",
    roomId: winTargetRoom.id,
    roomName: winTargetRoom.name,
    status: winAck ? "pass" : "risk",
    title: tr("High-Rise Window Restrictors & Invisible Safety Mesh", "全屋高层窗安全限位器 / 隐形防护网", "全屋高層窗限位器 / 隱形防護網", "高層窓ストッパー・落下防止ネット"),
    summary: winAck
      ? tr(
          `${effectiveWindowCount} exterior window/balcony openings confirmed with ≤100mm child safety restrictors`,
          `已确认全屋 ${effectiveWindowCount} 处外窗/阳台开启扇加装限位器（≤10cm）与金刚网/隐形防护网`,
          `已確認全屋 ${effectiveWindowCount} 處外窗/陽台加裝安全限位器`,
          `全窓・バルコニー ${effectiveWindowCount} 箇所に開口10cm制限ストッパー設置確認済`,
        )
      : tr(
          `${effectiveWindowCount} exterior window & balcony openings need ≤100mm safety restrictors + anti-fall screen`,
          `扫描到全屋 ${effectiveWindowCount} 处外窗及阳台推拉门，有娃高层必配开启限位器（≤10cm）与金刚纱窗锁`,
          `掃描到全屋 ${effectiveWindowCount} 處外窗及陽台門，必配安全限位器與防墜鎖`,
          `外窓・バルコニー ${effectiveWindowCount} 箇所に10cm開口制限ストッパーと落下防止鍵が必要です`,
        ),
    detail: tr(
      "GB 50096 mandates ≥1.1m window sill protection and ≤110mm opening restrictors on high-rise operable casement/sliding windows; avoid placing climbable beds/stools under sills.",
      "依据 GB 50096 规范：高层住宅平开窗/推拉窗均须加装儿童钥匙安全限位器（开启净宽 ≤10cm）或隐形防坠钢丝网，并配合阳台封窗金刚锁。",
      "高層外窗須加裝開啟 ≤10cm 限位器或隱形防墜網，封陽台配兒童鑰匙鎖。",
      "高層住宅の開閉窓にはチャイルドロック付ストッパー（開口10cm以下）と防墜スクリーンを設置します。",
    ),
    standardRef: "GB 50096 高层住宅外窗防坠安全规范",
    itemCount: effectiveWindowCount,
    estimatedCny: effectiveWindowCount * 85,
    acknowledged: winAck,
    focus3D: { x: winPt.x, y: 1.15, z: winPt.z, distance: 4.5, radius: 0.45 },
  });

  // 2. Interior door anti-pinch hinge strips & silent magnetic door stoppers
  const doorCount = Math.max(1, fp.doors.length);
  const mainDoor = fp.doors[Math.min(1, fp.doors.length - 1)] ?? fp.doors[0];
  const doorPt = mainDoor ? { x: r3(mainDoor.x), z: r3(mainDoor.z) } : roomCenter(living, fp);
  const doorAck = ackSet.has("door_pinch_guard_stopper");
  checks.push({
    id: "door_pinch_guard_stopper",
    roomId: living.id,
    roomName: tr("All Interior Doors", "全屋室内房门", "全屋室內房門", "全室内ドア"),
    status: doorAck ? "pass" : "warn",
    title: tr("Door Anti-Pinch Hinge Strips & Silent Magnetic Stoppers", "全屋房门防夹手门缝条 + 静音磁吸门吸", "全屋房門防夾手條 + 靜音磁吸門吸", "ドア指挟み防止ガード＋静音マグネット戸当り"),
    summary: doorAck
      ? tr(
          `${doorCount} interior doors equipped with full-height finger-pinch strips & soft magnetic stoppers`,
          `已确认全屋 ${doorCount} 樘室内房门配齐防夹手门缝防护条 + 静音磁吸门吸/防反锁缓冲垫`,
          `已確認全屋 ${doorCount} 扇房門配齊防夾手條與磁吸門吸`,
          `全 ${doorCount} 枚の室内ドアに指挟み防止・静音戸当り設置済`,
        )
      : tr(
          `${doorCount} interior doors detected — fit anti-pinch hinge strips + floor/wall magnetic stoppers`,
          `按户型自动核算全屋 ${doorCount} 处房门，建议统一加装门缝防夹手条、静音磁吸门吸与防反锁安全卡`,
          `全屋共 ${doorCount} 扇房門，建議加裝防夾手條與靜音磁吸門吸`,
          `室内ドア ${doorCount} 箇所に指挟み防止カバーと静音戸当りの取付を推奨`,
        ),
    detail: tr(
      "Draft cross-breezes slam hinged bedroom/bath doors unexpectedly — full-height hinge-side PVC guards plus concealed flush magnetic stoppers prevent toddler finger crush injuries and tripping.",
      "穿堂风极易猛然关门夹伤幼童手指！推荐地装隐藏磁吸门吸（不凸出不绊脚）+ 铰链侧 120cm 防夹手挡条 + 门顶防反锁静音海绵卡。",
      "穿堂風易猛關房門夾傷手指，推薦隱藏式地磁門吸加門縫防夾手條。",
      "急な風でのドア閉まりによる指挟みを防ぐため、フラット床付マグネット戸当りと丁番側ガードを全室に設置します。",
    ),
    standardRef: "EN 16654 室内房门儿童防夹手防护",
    itemCount: doorCount,
    estimatedCny: doorCount * 65,
    acknowledged: doorAck,
    focus3D: { x: doorPt.x, y: 1.0, z: doorPt.z, distance: 4.4, radius: 0.42 },
  });

  // 3. Living / Dining sharp corners & low-cabinet drawer safety locks
  const sharpTargets = placements.filter((p) => {
    const it = findItem(p.itemId);
    if (!it) return false;
    return (
      it.category === "coffee_table" ||
      it.category === "dining_table" ||
      it.category === "tv_cabinet" ||
      it.category === "sideboard" ||
      it.shape === "table"
    );
  });
  const lowCabinets = (cabinets?.items ?? []).filter(
    (c) => c.kind === "tv_wall" || c.kind === "sideboard" || c.kind === "bay_window_desk" || c.kind === "entryway",
  );
  const primarySharp = sharpTargets[0];
  const cornerPt = primarySharp
    ? { x: r3(primarySharp.x), z: r3(primarySharp.z) }
    : lowCabinets[0]?.worldPos
      ? { x: r3(lowCabinets[0].worldPos.x), z: r3(lowCabinets[0].worldPos.z) }
      : roomCenter(living, fp);
  const cornerCount = Math.max(4, sharpTargets.length * 4 + lowCabinets.length * 3);
  const cornerAck = ackSet.has("sharp_corner_drawer_lock");
  checks.push({
    id: "sharp_corner_drawer_lock",
    roomId: primarySharp?.roomId ?? living.id,
    roomName: living.name,
    status: cornerAck ? "pass" : sharpTargets.length > 0 ? "warn" : "pass",
    title: tr("Living/Dining Corner Guards & Low-Cabinet Drawer Locks", "客餐厅锐角桌角防撞护角 & 矮柜抽屉安全锁", "客餐廳防撞護角 & 矮櫃抽屜安全鎖", "角ガード・ローボード引出しチャイルドロック"),
    summary: cornerAck
      ? tr(
          `${sharpTargets.length} table/console piece(s) & ${lowCabinets.length} low cabinet(s) protected with silicone guards & magnetic drawer locks`,
          `已确认客餐厅 ${sharpTargets.length} 件桌几锐角护角与 ${lowCabinets.length} 组矮柜抽屉隐形磁力锁到位`,
          `已確認客餐廳 ${sharpTargets.length} 件桌几護角與 ${lowCabinets.length} 組抽屜鎖到位`,
          `テーブル ${sharpTargets.length} 点の角ガードと収納 ${lowCabinets.length} 台のロック設置済`,
        )
      : tr(
          `Found ${sharpTargets.length} table/console piece(s) & ${lowCabinets.length} cabinet(s) — fit food-grade silicone corner guards & concealed drawer locks`,
          `扫描客餐厅茶几/餐桌/电视柜共 ${sharpTargets.length} 件家具与 ${lowCabinets.length} 组定制柜，建议配齐 ${cornerCount} 枚硅胶护角与隐形抽屉安全锁`,
          `客餐廳掃描到 ${sharpTargets.length} 件桌几與 ${lowCabinets.length} 組櫃體，建議加裝護角與抽屜安全鎖`,
          `LDKのテーブル ${sharpTargets.length} 点・収納 ${lowCabinets.length} 台にシリコン角ガードと隠しロックを推奨`,
        ),
    detail: tr(
      "Toddler head height (65–95cm) aligns right with dining table & coffee table corners; pair transparent food-grade silicone bumpers with concealed magnetic cabinet drawer locks.",
      "1–5 岁幼童奔跑时头部高度（65–95cm）正好齐平餐桌/茶几尖角；选圆弧家具或配食品级硅胶防撞角，80cm 以下抽屉加隐形磁吸锁防夹手及误翻杂物。",
      "幼童头部高度齊平桌角，建議選圓弧桌或加食品級防撞角，低處抽屜配隱形磁吸鎖。",
      "幼児の頭部高さ（65〜95cm）とテーブル角が一致するため、丸角仕上げやシリコン角ガード＋隠しマグネットロックを併用します。",
    ),
    standardRef: "GB 28007 家具锐角倒圆 R≥10mm / 防夹抽屉锁",
    itemCount: cornerCount,
    estimatedCny: Math.max(90, cornerCount * 12),
    acknowledged: cornerAck,
    focus3D: { x: cornerPt.x, y: 0.62, z: cornerPt.z, distance: 4.5, radius: 0.55 },
  });

  // 4. Bathroom Anti-Slip Rating (R10 / Wet-zone Grooved Stone) + Thermostatic Anti-Scald Shower
  const bathPt = roomCenter(bath, fp);
  const bathTile = tiling?.rooms?.[bath.id];
  const hasMatteTile = Boolean(
    bathTile && (bathTile.material === "porcelain" || bathTile.material === "stone" || bathTile.material === "ceramic"),
  );
  const bathAck = ackSet.has("bath_antislip_thermostatic");
  checks.push({
    id: "bath_antislip_thermostatic",
    roomId: bath.id,
    roomName: bath.name,
    status: bathAck ? "pass" : hasMatteTile ? "warn" : "risk",
    title: tr("Bathroom R10 Anti-Slip Flooring & Thermostatic Anti-Scald Shower", "卫生间防滑等级（R10/湿区拉槽）+ 恒温防烫花洒", "浴室 R10 防滑地磚 + 恆溫防燙花灑", "浴室R10防滑床・サーモスタット火傷防止水栓"),
    summary: bathAck
      ? tr(
          "R10 matte wet-zone flooring / grooved shower stone & 38°C thermostatic anti-scald valve verified",
          "已确认卫生间选用 R10 哑光防滑砖/淋浴拉槽石，并配置 38°C 恒温防烫花洒与淋浴防爆膜",
          "已確認浴室 R10 防滑地磚與 38°C 恆溫防燙花灑",
          "R10防滑床と38℃安全ロック付サーモスタット水栓を確認済",
        )
      : tr(
          "Specify R10+ wet-area slip rating (or grooved stone) + 38°C lock thermostatic shower valve + anti-shatter glass film",
          "有娃卫生间地面必须选用 ≥R10 哑光防滑砖（淋浴区配拉槽石导水），并装 38°C 安全锁恒温花洒防冲澡烫伤",
          "浴室地面必選 ≥R10 防滑磚或拉槽石，並配 38°C 恆溫防燙花灑",
          "浴室床はR10以上の防滑タイル＋38℃火傷防止サーモスタット水栓・飛散防止フィルムを指定",
        ),
    detail: tr(
      "Children's skin scalds in <3 seconds above 50°C — a 38°C physical-button thermostatic mixer + R10 matte tile + tempered shower glass explosion-proof film are essential.",
      "儿童皮肤在 50°C 以上 3 秒即可烫伤！推荐带 38°C 物理安全锁的恒温花洒（配合燃气零冷水/恒温热水器）、淋浴隔断贴 3C 防爆膜、地砖静摩擦系数 ≥R10。",
      "兒童皮膚遇 50°C 水極易燙傷，必裝 38°C 安全鎖恆溫花灑、3C 防爆膜及 R10 防滑磚。",
      "50℃以上で幼児は数秒で火傷します。38℃安全ボタン付サーモスタット水栓とR10防滑床・飛散防止フィルムを推奨。",
    ),
    standardRef: "DIN 51130 R10 防滑 + 38°C 恒温防烫安全锁",
    itemCount: fp.rooms.filter((r) => r.kind === "bathroom").length || 1,
    estimatedCny: 1280,
    acknowledged: bathAck,
    focus3D: { x: bathPt.x, y: 0.95, z: bathPt.z, distance: 4.1, radius: 0.5 },
  });

  // 5. Kitchen Child Safety Gate / Hob Child-Lock & Anti-Scald Purifier Tap
  const kitCab = cabinets?.items?.find((c) => c.kind === "kitchen_base");
  const kitPt = kitCab?.worldPos ? { x: r3(kitCab.worldPos.x), z: r3(kitCab.worldPos.z) } : roomCenter(kitchen, fp);
  const kitAck = ackSet.has("kitchen_gate_hob_lock");
  checks.push({
    id: "kitchen_gate_hob_lock",
    roomId: kitchen.id,
    roomName: kitchen.name,
    status: kitAck ? "pass" : "warn",
    title: tr("Kitchen Safety Gate, Hob Child-Lock & Anti-Scald Water Tap", "厨房儿童安全门栏 / 灶具童锁与净水直饮防烫", "廚房兒童安全門欄 / 灶具童鎖與防燙直飲", "キッチン安全ゲート・コンロチャイルドロック・給湯誤操作防止"),
    summary: kitAck
      ? tr(
          "Kitchen doorway child gate, flameout/hob child-lock & anti-scald instant-hot water lock confirmed",
          "已确认厨房推拉门/安全门栏、燃气灶熄火童锁及管线机/净饮机童锁防烫配置",
          "已確認廚房安全門欄、灶具童鎖與防燙直飲機童鎖",
          "キッチンゲート・コンロロック・給湯チャイルドロック確認済",
        )
      : tr(
          "Isolate cooking zone with sliding door/safety gate + press-and-turn hob child lock + instant-hot tap child lock",
          "建议在厨房门洞加装免打孔儿童安全门栏（或锁闭推拉门），选用下压式童锁燃气灶与带防烫童锁的净水加热直饮机",
          "廚房門洞建議加裝安全門欄，選用童鎖灶具與防燙童鎖直飲機",
          "キッチン入口の安全ゲート＋コンロチャイルドロック＋熱湯誤吐出防止ロックを推奨",
        ),
    detail: tr(
      "Keep knives & detergents in upper drawers with child locks; require gas/induction hob child-lock plus auto-shutoff and dual-step hot-water dispenser unlock for toddlers.",
      "刀具/清洁剂收纳于 1.2m 以上或带童锁抽屉；灶具必选热电偶熄火保护 + 下压童锁旋钮；餐边柜/厨房管线机热水出水须带独立童锁防误触烫伤。",
      "刀具與清潔劑放高處或加童鎖；灶具帶熄火保護與童鎖，熱水直飲機須配防燙鎖。",
      "包丁・洗剤は高所またはロック付収納へ。コンロは立消え安全装置＋チャイルドロック、給湯器は2段階ロック式を選定します。",
    ),
    standardRef: "GB 16410 灶具熄火童锁 + 厨区物理隔断",
    itemCount: 3,
    estimatedCny: 420,
    acknowledged: kitAck,
    focus3D: { x: kitPt.x, y: 0.92, z: kitPt.z, distance: 4.3, radius: 0.52 },
  });

  // 6. Low-VOC Eco-Auxiliary Materials Checklist (synced live with ecoMaterialsChecked!)
  const ecoCheckedCount = ecoCheckedSet.size;
  const ecoTotalCount = ECO_MATERIAL_CATALOG.length;
  const ecoMaterialScore = Math.round(
    ECO_MATERIAL_CATALOG.reduce((s, item) => s + (ecoCheckedSet.has(item.id) ? item.weight : 0), 0),
  );
  const ecoStatus: KidsSafetyStatus =
    ecoMaterialScore >= 84 ? "pass" : ecoMaterialScore >= 40 ? "warn" : "risk";
  const livPt = roomCenter(living, fp);
  checks.push({
    id: "eco_low_voc_materials",
    roomId: living.id,
    roomName: tr("Whole Home", "全屋环保辅材", "全屋環保輔材", "全館低VOC副資材"),
    status: ecoStatus,
    title: tr("Low-VOC Eco-Auxiliary Material Audit (5 Key Items)", "低 VOC 环保辅材核对清单（5 大隐蔽源头）", "低 VOC 環保輔材核對清單（5 大源頭）", "低VOC環境配慮副資材チェック（5項目）"),
    summary: tr(
      `${ecoCheckedCount}/${ecoTotalCount} eco-auxiliary specs verified (${ecoMaterialScore}/100) — boards, putty/paint, MS sealant, polyurea grout & glue`,
      `已核对确认 ${ecoCheckedCount}/${ecoTotalCount} 项核心环保辅材（环保分 ${ecoMaterialScore}/100）：ENF 板材、净味腻子乳胶漆、MS 胶、聚脲美缝与无醛胶`,
      `已核對 ${ecoCheckedCount}/${ecoTotalCount} 項核心環保輔材（環保分 ${ecoMaterialScore}/100）`,
      `低VOC副資材 ${ecoCheckedCount}/${ecoTotalCount} 項目確認済（スコア ${ecoMaterialScore}/100）`,
    ),
    detail: tr(
      "Over 60% of post-renovation formaldehyde & TVOC spikes come from hidden auxiliary adhesives, putty glues, and cheap glass sealants — tick off every item below during material delivery.",
      "完工后超 60% 的甲醛与 TVOC 异味并非只来自柜体，而源于腻子胶水、玻璃胶、背胶与美缝剂！逐项勾选核验进场环保辅材，直接提升全屋环保安全分。",
      "完工後大量異味源自膩子膠、玻璃膠與美縫劑，逐項勾選核驗可直接提升環保評分。",
      "竣工後のホルムアルデヒド・TVOCの多くは副資材（接着剤・パテ・シーリング）に由来します。搬入時に5項目を必ず検収してください。",
    ),
    standardRef: "GB 18582 / GB 18583 / GB/T 39600 ENF",
    itemCount: ecoTotalCount,
    estimatedCny: (ecoTotalCount - ecoCheckedCount) * 320,
    acknowledged: ecoCheckedCount === ecoTotalCount,
    focus3D: { x: livPt.x, y: 1.2, z: livPt.z, distance: 5.8, radius: 0.65 },
  });

  const counts = {
    pass: checks.filter((c) => c.status === "pass").length,
    warn: checks.filter((c) => c.status === "warn").length,
    risk: checks.filter((c) => c.status === "risk").length,
  };

  // Weighted composite score: 5 spatial safety checks (70% total) + eco-material score (30%)
  const spatialChecks = checks.filter((c) => c.id !== "eco_low_voc_materials");
  const spatialAvg =
    spatialChecks.reduce((s, c) => s + (c.status === "pass" ? 100 : c.status === "warn" ? 68 : 34), 0) /
    Math.max(1, spatialChecks.length);
  const score = Math.round(spatialAvg * 0.7 + ecoMaterialScore * 0.3);

  const gradeLabel: I18n =
    score >= 88
      ? tr("Childproof Certified · Move-in Ready", "全屋适娃五星防护 · 安心入住", "全屋適娃五星防護 · 安心入住", "全館チャイルドセーフティ優良")
      : score >= 70
        ? tr("Good · Complete Remaining Checklist", "整体良好 · 补齐待办清单即达标", "整體良好 · 補齊清單即達標", "良好・残り項目対応で基準達成")
        : tr("Action Needed · High-Priority Childproofing", "存在关键防护缺口 · 建议优先加装", "存在防護缺口 · 建議優先加裝", "要対策・優先的に安全対策を実施");

  const totalEstimatedCny = checks.reduce((s, c) => s + (c.status === "pass" ? 0 : c.estimatedCny), 0);

  return {
    score,
    ecoMaterialScore,
    ecoCheckedCount,
    ecoTotalCount,
    gradeLabel,
    counts,
    totalEstimatedCny,
    checks,
  };
}
