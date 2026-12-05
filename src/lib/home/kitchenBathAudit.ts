// Item #161 Wave 3: Kitchen Ergonomics (Height-Based High-Low Countertop) & Kitchen/Bath/Balcony Anti-Pitfall Audit Engine.
// Pure TypeScript, browser- & server-safe, deterministic 3D world coordinates for smooth camera fly-to.
import type { CabinetSettings, CabinetSpec } from "./cabinet/types";
import { tr } from "./electric/labels";
import { roomInterior } from "./geometry";
import type { ClimateZone, ElectricSettings, Floorplan, I18n, Placement, Room } from "./types";

export type KitchenHighLowResult = {
  chefHeightCm: number;
  prepSinkMinCm: number;
  prepSinkMaxCm: number;
  prepSinkRecommendedCm: number;
  hobMinCm: number;
  hobMaxCm: number;
  hobRecommendedCm: number;
  stepDiffCm: number;
  wallCabinetBottomCm: number;
  explanation: I18n;
};

export type KitchenBathSpace = "kitchen" | "bathroom" | "balcony";
export type AuditStatus = "pass" | "warn" | "risk";

export type KitchenBathCheckId =
  | "high_low_counter"
  | "arc_backsplash_foil"
  | "under_sink_leak_drain"
  | "range_hood_check_valve"
  | "builtin_appliance_vent"
  | "balcony_laundry_setup"
  | "bath_vanity_wall_toilet";

export type KitchenBathCheckItem = {
  id: KitchenBathCheckId;
  space: KitchenBathSpace;
  roomId: string;
  roomName: I18n;
  status: AuditStatus;
  title: I18n;
  summary: I18n;
  detail: I18n;
  standardRef: string;
  focus3D: { x: number; y: number; z: number; distance: number; radius: number };
  cabinetId?: string;
};

export type KitchenBathAuditReport = {
  ergonomics: KitchenHighLowResult;
  score: number;
  counts: { pass: number; warn: number; risk: number };
  checks: KitchenBathCheckItem[];
};

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * Compute ergonomic golden high-low kitchen countertop heights from primary cook's height (cm).
 * Formula:
 *   Prep / Sink zone = height / 2 + 5~10 cm (recommended: +7.5 cm)
 *   Cooking / Hob zone = Prep / Sink zone - 8~10 cm (recommended: -9 cm)
 */
export function computeKitchenHighLowCounter(rawChefHeightCm = 165): KitchenHighLowResult {
  const chefHeightCm = Math.round(clamp(Number.isFinite(rawChefHeightCm) ? rawChefHeightCm : 165, 140, 205));
  const prepSinkMinCm = Math.round(chefHeightCm / 2 + 5);
  const prepSinkMaxCm = Math.round(chefHeightCm / 2 + 10);
  const prepSinkRecommendedCm = Math.round(chefHeightCm / 2 + 7.5);
  const hobMinCm = prepSinkRecommendedCm - 10;
  const hobMaxCm = prepSinkRecommendedCm - 8;
  const hobRecommendedCm = prepSinkRecommendedCm - 9;
  const stepDiffCm = prepSinkRecommendedCm - hobRecommendedCm;
  const wallCabinetBottomCm = Math.round(clamp(prepSinkRecommendedCm + 68, 148, 172));

  return {
    chefHeightCm,
    prepSinkMinCm,
    prepSinkMaxCm,
    prepSinkRecommendedCm,
    hobMinCm,
    hobMaxCm,
    hobRecommendedCm,
    stepDiffCm,
    wallCabinetBottomCm,
    explanation: tr(
      `For ${chefHeightCm} cm cook height: set prep/sink counter at ${prepSinkRecommendedCm} cm (${prepSinkMinCm}–${prepSinkMaxCm} cm) so washing doesn't strain the lower back, and drop the hob zone by ${stepDiffCm} cm to ${hobRecommendedCm} cm so wok tossing doesn't lift the shoulders.`,
      `常做饭人身高 ${chefHeightCm} cm：洗菜/备菜高台建议 ${prepSinkRecommendedCm} cm（黄金区间 ${prepSinkMinCm}–${prepSinkMaxCm} cm，洗菜不弯腰），炒菜灶台低台建议降 ${stepDiffCm} cm 至 ${hobRecommendedCm} cm（掂勺不架胳膊），吊柜底距地建议 ${wallCabinetBottomCm} cm 防碰头。`,
      `常煮飯身高 ${chefHeightCm} cm：洗菜/備菜高台建議 ${prepSinkRecommendedCm} cm（${prepSinkMinCm}–${prepSinkMaxCm} cm），炒菜灶台低台降 ${stepDiffCm} cm 至 ${hobRecommendedCm} cm，吊櫃底距地建議 ${wallCabinetBottomCm} cm 防撞頭。`,
      `身長 ${chefHeightCm} cm 基準：シンク・下ごしらえ台 ${prepSinkRecommendedCm} cm（推奨 ${prepSinkMinCm}〜${prepSinkMaxCm} cm）、コンロ台は ${stepDiffCm} cm 低めの ${hobRecommendedCm} cm、吊戸棚下端は ${wallCabinetBottomCm} cm が快適です。`,
    ),
  };
}

function focusForSpace(
  fp: Floorplan,
  room: Room | undefined,
  cab: CabinetSpec | undefined,
  y = 0.95,
  distance = 4.6,
): { x: number; y: number; z: number; distance: number; radius: number } {
  if (cab?.worldPos) {
    return {
      x: cab.worldPos.x,
      y: Math.max(0.55, Math.min(1.5, y)),
      z: cab.worldPos.z,
      distance,
      radius: 0.55,
    };
  }
  const target = room ?? fp.rooms[0];
  const ctr = target ? roomInterior(target.polygon) : { x: 0, z: 0 };
  return {
    x: Math.round(ctr.x * 1000) / 1000,
    y,
    z: Math.round(ctr.z * 1000) / 1000,
    distance: distance + 0.4,
    radius: 0.65,
  };
}

export function auditKitchenBathLanding(input: {
  fp: Floorplan;
  cabinets?: CabinetSettings;
  electric?: ElectricSettings;
  placements?: Placement[];
  chefHeightCm?: number;
  climateZone?: ClimateZone;
}): KitchenBathAuditReport {
  const { fp, cabinets, electric, climateZone } = input;
  const items = cabinets?.items ?? [];
  const chefHeightCm = input.chefHeightCm ?? cabinets?.kitchenChefHeightCm ?? 165;
  const ergonomics = computeKitchenHighLowCounter(chefHeightCm);

  const kitchenRoom = fp.rooms.find((r) => r.kind === "kitchen") ?? fp.rooms[0];
  const bathRoom = fp.rooms.find((r) => r.kind === "bathroom") ?? fp.rooms[0];
  const balconyRoom =
    fp.rooms.find((r) => r.kind === "balcony" || r.kind === "laundry") ??
    fp.rooms.find((r) => r.kind === "living") ??
    fp.rooms[0];

  const kitchenBase = items.find((c) => c.kind === "kitchen_base");
  const kitchenTall = items.find((c) => c.kind === "kitchen_tall");
  const balconyCab = items.find((c) => c.kind === "balcony_laundry");
  const bathCab = items.find((c) => c.kind === "bath_vanity");

  const checks: KitchenBathCheckItem[] = [];

  // 1. Golden High-Low Countertop Check
  const baseHeightCm = kitchenBase ? Math.round((kitchenBase.heightMm + 32) / 10) : 0; // +32mm countertop slab
  const hasHighLow = Boolean(kitchenBase && (kitchenBase.highLowStepMm ?? 0) >= 80 && (kitchenBase.highLowStepMm ?? 0) <= 100);
  const heightNearIdeal =
    kitchenBase && baseHeightCm >= ergonomics.prepSinkMinCm - 3 && baseHeightCm <= ergonomics.prepSinkMaxCm + 3;
  const highLowStatus: AuditStatus =
    kitchenBase && (hasHighLow || heightNearIdeal) ? (hasHighLow ? "pass" : "warn") : kitchenBase ? "warn" : "risk";

  checks.push({
    id: "high_low_counter",
    space: "kitchen",
    roomId: kitchenRoom?.id ?? "kitchen",
    roomName: kitchenRoom?.name ?? tr("Kitchen", "厨房", "廚房", "キッチン"),
    status: highLowStatus,
    title: tr("Golden High-Low Kitchen Countertop", "厨房黄金高低台面校核", "廚房黃金高低台面校核", "キッチン高低差カウンター診断"),
    summary: kitchenBase
      ? tr(
          `Current base ~${baseHeightCm} cm · Target Prep ${ergonomics.prepSinkRecommendedCm} cm / Hob ${ergonomics.hobRecommendedCm} cm (Δ${ergonomics.stepDiffCm} cm)`,
          `当前地柜含台面约 ${baseHeightCm} cm · 推荐备菜洗菜 ${ergonomics.prepSinkRecommendedCm} cm / 灶台 ${ergonomics.hobRecommendedCm} cm（落差 ${ergonomics.stepDiffCm} cm）`,
          `現有地櫃連台面約 ${baseHeightCm} cm · 推薦洗菜 ${ergonomics.prepSinkRecommendedCm} cm / 灶台 ${ergonomics.hobRecommendedCm} cm（落差 ${ergonomics.stepDiffCm} cm）`,
          `現在約 ${baseHeightCm} cm・推奨シンク ${ergonomics.prepSinkRecommendedCm} cm／コンロ ${ergonomics.hobRecommendedCm} cm（段差 ${ergonomics.stepDiffCm} cm）`,
        )
      : tr(
          `No kitchen base cabinet yet · Recommended ${ergonomics.prepSinkRecommendedCm} / ${ergonomics.hobRecommendedCm} cm`,
          `尚未配置厨房地柜 · 建议按 ${chefHeightCm} cm 身高落位高台 ${ergonomics.prepSinkRecommendedCm} cm / 低台 ${ergonomics.hobRecommendedCm} cm`,
          `尚未配置廚房地櫃 · 建議按 ${chefHeightCm} cm 身高配置高台 ${ergonomics.prepSinkRecommendedCm} cm / 低台 ${ergonomics.hobRecommendedCm} cm`,
          `キッチン下台未配置・身長 ${chefHeightCm} cm 基準で ${ergonomics.prepSinkRecommendedCm}/${ergonomics.hobRecommendedCm} cm を推奨`,
        ),
    detail: ergonomics.explanation,
    standardRef: "GB/T 11228 住宅厨房人体工学 · 高低台 Δ8–10cm",
    focus3D: focusForSpace(fp, kitchenRoom, kitchenBase, 0.92, 4.4),
    cabinetId: kitchenBase?.id,
  });

  // 2. Integral Arc Backsplash & Under-Sink Moisture Aluminum Foil
  const isPlywoodKitchen = kitchenBase?.material === "plywood_multi";
  const humidRisk = climateZone === "south_humid" && kitchenBase && !isPlywoodKitchen;
  checks.push({
    id: "arc_backsplash_foil",
    space: "kitchen",
    roomId: kitchenRoom?.id ?? "kitchen",
    roomName: kitchenRoom?.name ?? tr("Kitchen", "厨房", "廚房", "キッチン"),
    status: kitchenBase ? (isPlywoodKitchen ? "pass" : humidRisk ? "risk" : "warn") : "warn",
    title: tr("Integral Arc Backsplash & Under-Sink Moisture Foil", "一体圆弧挡水条 + 台下盆防潮铝箔", "一體圓弧擋水條 + 台下盆防潮鋁箔", "一体型R水返し＋シンク下防湿アルミ"),
    summary: isPlywoodKitchen
      ? tr(
          "Moisture-resistant plywood selected · Confirm integral R-arc quartz backsplash & under-sink foil lining",
          "已选防潮多层板柜体 · 落地核对台面一体圆弧挡水条（拒直角玻璃胶发黑）与水槽柜底防潮铝箔",
          "已選防潮多層板櫃體 · 核對一體圓弧擋水條與水槽櫃底防潮鋁箔",
          "耐湿合板選定済・一体R水返しとシンク下防湿アルミ箔を施工確認",
        )
      : tr(
          "Switch kitchen base carcass to moisture-resistant plywood + specify integral R-arc backsplash & under-sink foil",
          "建议厨房地柜改用 ENF 多层实木防潮板，并必加台面一体圆弧挡水条与台下盆防潮铝箔",
          "建議廚房地櫃改用防潮多層板，加配一體圓弧擋水條與水槽底鋁箔",
          "キッチン下台は耐湿合板へ変更し、一体R水返しと防湿アルミ箔を指定推奨",
        ),
    detail: tr(
      "Integral coved quartz backsplash eliminates moldy silicone joints; undermount sink requires steel bracket support + bottom aluminum foil liner against condensation.",
      "台面做一体圆弧挡水（或墙压地砖免挡水条）彻底告别发黑玻璃胶；台下盆需加承重托架并在水槽底板满贴加厚防潮铝箔纸防冷凝水泡胀。",
      "台面做一體圓弧擋水告別發黑玻璃膠；台下盆需加托架並貼加厚防潮鋁箔防冷凝水。",
      "継ぎ目のない一体R水返しでカビを防ぎ、アンダーシンク下は防湿アルミシート＋補強金具で結露膨張を防止します。",
    ),
    standardRef: "JGJ/T 184 厨柜防潮与台下盆工艺",
    focus3D: focusForSpace(fp, kitchenRoom, kitchenBase, 0.88, 4.2),
    cabinetId: kitchenBase?.id,
  });

  // 3. Under-Sink Leak Floor Drain + Purifier/Disposer
  const hasPurifierOrDisposer = Boolean(
    electric?.kitchen?.includes("purifier") || electric?.kitchen?.includes("disposer"),
  );
  checks.push({
    id: "under_sink_leak_drain",
    space: "kitchen",
    roomId: kitchenRoom?.id ?? "kitchen",
    roomName: kitchenRoom?.name ?? tr("Kitchen", "厨房", "廚房", "キッチン"),
    status: hasPurifierOrDisposer ? "pass" : "warn",
    title: tr("Under-Sink Leak Floor Drain & Water-Appliance Reserve", "洗菜盆下预留防漏地漏 + 净水/厨余位", "洗菜盆下預留防漏地漏 + 淨水/廚餘位", "シンク下漏水排水口＋浄水器電源"),
    summary: hasPurifierOrDisposer
      ? tr(
          "Purifier/disposer sockets active · Reserve dedicated anti-odor floor drain + water-leak sensor under sink",
          "已预留净水/垃圾处理器点位 · 建议在洗菜盆柜正下方加装防漏水地漏与溢水传感器",
          "已預留淨水/廚餘點位 · 建議在洗菜盆下加裝防漏地漏與溢水感應器",
          "浄水器・ディスポーザー電源設定済・シンク下漏水排水口と水漏れセンサー併設推奨",
        )
      : tr(
          "Add purifier/disposer 5-hole sockets (500mm) + under-sink overflow floor drain before tiling",
          "水电交底阶段建议补齐水槽下 2–3 个五孔插座（距地 500mm）与防漏水隐蔽地漏",
          "水電交底建議補齊水槽下 2–3 個五孔插座與防漏地漏",
          "タイル前にシンク下コンセント（GL+500mm）と漏水用排水口を確保してください",
        ),
    detail: tr(
      "If RO purifier tubing or dishwasher drain loosens, a concealed dry-seal floor drain under the sink prevents flooding hardwood floors in adjacent dining/living rooms.",
      "净水器、洗碗机与水槽角阀集中在水槽柜内，底部预留防臭防漏地漏并搭配水浸传感器，可避免爆管浸泡客餐厅木地板。",
      "淨水器、洗碗機及角閥集中於水槽櫃，底部預留防漏地漏配水浸感應器可防泡壞客餐廳木地板。",
      "浄水器・食洗機の接続部が緩んでも、シンク下の封水トラップ付排水口＋漏水センサーでLDK床の浸水を防ぎます。",
    ),
    standardRef: "CJJ/T 245 厨卫排水防渗漏规范",
    focus3D: focusForSpace(fp, kitchenRoom, kitchenBase, 0.45, 4.3),
    cabinetId: kitchenBase?.id,
  });

  // 4. Range Hood Secondary Exhaust & Check Valve
  checks.push({
    id: "range_hood_check_valve",
    space: "kitchen",
    roomId: kitchenRoom?.id ?? "kitchen",
    roomName: kitchenRoom?.name ?? tr("Kitchen", "厨房", "廚房", "キッチン"),
    status: kitchenBase ? "warn" : "warn",
    title: tr("Range Hood Flue Check Valve & Secondary Exhaust", "烟机止逆阀 + 二次排烟防串味", "抽油煙機止逆閥 + 二次排煙防串味", "レンジフード逆流防止弁・排気シール"),
    summary: tr(
      "Upgrade builder plastic valve to stainless/silicone check valve (Ø160–180mm) & seal duct prior to ceiling closure",
      "封吊顶前必换全密封硅胶/不锈钢烟道止逆阀（Φ160–180mm），预埋烟管并校验吊柜开孔",
      "封吊頂前必換全密封煙道止逆閥（Φ160–180mm），預埋煙管防串味",
      "天井施工前にシリコン密閉逆流防止弁へ交換し、ダクト径Φ160–180mmを確保",
    ),
    detail: tr(
      "Keep exhaust duct length ≤ 2.5m with ≤ 2 bends; install check valve on tiled flue opening with silicone sealant + aluminum foil tape so neighbor cooking odors never backflow.",
      "烟管总长宜 ≤ 2.5m、弯头不超过 2 个；贴完烟道砖后用玻璃胶打底装品牌止逆阀，铝箔胶带缠紧接口，彻底杜绝邻居油烟倒灌。",
      "煙管總長宜 ≤ 2.5m、彎頭不超 2 個；貼磚後用密封膠裝品牌止逆閥配鋁箔膠帶徹底防串味。",
      "排気ダクトは2.5m以内・曲がり2箇所以下とし、タイル施工後に逆流防止弁を気密施工してください。",
    ),
    standardRef: "GB 50096 住宅排烟道防倒灌验收",
    focus3D: focusForSpace(fp, kitchenRoom, kitchenBase, 1.55, 4.4),
    cabinetId: kitchenBase?.id,
  });

  // 5. Built-in Appliance Ventilation Gaps (Zero-Built-in Fridge + Oven/Steamer)
  const hasTallOven = Boolean(kitchenTall);
  checks.push({
    id: "builtin_appliance_vent",
    space: "kitchen",
    roomId: kitchenRoom?.id ?? "kitchen",
    roomName: kitchenRoom?.name ?? tr("Kitchen", "厨房", "廚房", "キッチン"),
    status: hasTallOven ? "pass" : "warn",
    title: tr("Built-In Fridge & Oven Ventilation Clearances", "嵌入式电器散热缝（零嵌冰箱 / 蒸烤箱）", "嵌入式電器散熱縫（零嵌雪櫃 / 蒸焗爐）", "ビルトイン家電放熱クリアランス"),
    summary: hasTallOven
      ? tr(
          "Kitchen tall appliance bay present · Verify 4–5mm side / 9mm top gap for zero-built-in fridge & 45mm rear vent for oven",
          "已配厨房高柜电器位 · 复核零嵌冰箱两侧 ≥4–5mm / 顶部 ≥9mm 散热缝，及蒸烤箱背板 ≥45mm 散热开孔",
          "已配廚房高櫃電器位 · 複核零嵌雪櫃兩側 ≥4–5mm、頂部 ≥9mm 及蒸焗爐背板 ≥45mm 散熱孔",
          "家電収納トール配置済・ビルトイン冷蔵庫左右5mm/上部9mm、オーブン背面45mm通気口を確認",
        )
      : tr(
          "Add kitchen tall unit or verify fridge alcove: 5mm/side for zero-built-in (50mm for standard), rear vent cutout + 16A circuit for oven",
          "如装零嵌冰箱需核对底部前散热 + 两侧各 5mm 缝隙（普通冰箱需 50–100mm）；蒸烤箱插座不可正对机身背部，需偏置相邻柜或加厚进深",
          "零嵌雪櫃需底部散熱 + 兩側各 5mm（普通雪櫃 50–100mm）；蒸焗爐插座需偏置並留背板散熱孔",
          "冷蔵庫は機種別の放熱隙間（ゼロクリアランス5mm／標準50mm）、オーブンは背面排気口と専用回路を確認",
        ),
    detail: tr(
      "For flush zero-built-in refrigerators (600mm depth), place the 10A socket inside an adjacent cabinet or high recess above 2100mm; built-in steam-ovens need a 580–600mm deep carcass, open back panel venting, and a dedicated 16A 4mm² circuit.",
      "600mm 纯平零嵌冰箱严禁把插座留在正后方（会顶出机身 3–4cm），应移至相邻柜或顶部吊柜；嵌入式蒸烤箱柜深 ≥580mm、背板镂空散热并配 16A 4mm² 独立回路。",
      "600mm 零嵌雪櫃插座不可留喺正後方，應移至相鄰櫃或頂部；蒸焗爐背板需鏤空散熱配 16A 獨立迴路。",
      "奥行600mmの冷蔵庫は背面コンセントを避け上部または隣接収納へ逃がし、オーブンは背面開口＋16A専用回路を確保します。",
    ),
    standardRef: "QB/T 4980 嵌入式厨电散热安装要求",
    focus3D: focusForSpace(fp, kitchenRoom, kitchenTall ?? kitchenBase, 1.35, 4.6),
    cabinetId: (kitchenTall ?? kitchenBase)?.id,
  });

  // 6. Balcony Washer-Dryer Stack + Robot Vacuum Dock Setup
  const hasBalconyDepthOk = Boolean(balconyCab && balconyCab.depthMm >= 650);
  const balconyStatus: AuditStatus = balconyCab ? (hasBalconyDepthOk && balconyCab.material === "plywood_multi" ? "pass" : "warn") : "warn";
  checks.push({
    id: "balcony_laundry_setup",
    space: "balcony",
    roomId: balconyRoom?.id ?? "balcony",
    roomName: balconyRoom?.name ?? tr("Balcony / Laundry", "阳台 / 家政区", "陽台 / 家政區", "バルコニー・ランドリー"),
    status: balconyStatus,
    title: tr("Balcony Stacked Washer-Dryer & Robot Vacuum Dock", "阳台洗烘叠放 (600×650) + 扫地机上下水基站", "陽台洗烘疊放 (600×650) + 掃地機上下水基站", "洗乾縦積み (600×650)＋ロボット掃除機基地"),
    summary: balconyCab
      ? tr(
          `Balcony unit ${balconyCab.widthMm}×${balconyCab.depthMm}mm · ${hasBalconyDepthOk ? "650mm+ depth fits 10kg washer+dryer flush" : "Increase depth to ≥650mm so washer door won't protrude"}`,
          `已配阳台家政柜（宽 ${balconyCab.widthMm}mm × 深 ${balconyCab.depthMm}mm）· ${hasBalconyDepthOk ? "进深 ≥650mm 满足 10kg 洗烘叠放纯平嵌入与扫地机基站位" : "建议加深至 ≥650–680mm 防止滚筒机门凸出"}`,
          `已配陽台家政櫃（闊 ${balconyCab.widthMm} × 深 ${balconyCab.depthMm}mm）· ${hasBalconyDepthOk ? "進深 ≥650mm 滿足洗烘純平嵌入" : "建議加深至 ≥650mm"}`,
          `ランドリー収納 ${balconyCab.widthMm}×${balconyCab.depthMm}mm・${hasBalconyDepthOk ? "奥行650mm以上で10kg洗乾縦積み対応" : "奥行650mm以上への拡張推奨"}`,
        )
      : tr(
          "No balcony housekeeping cabinet yet · One-click add 1.8m stacked washer-dryer + hand-wash sink + robot-dock bay",
          "尚未配置阳台洗烘家政柜 · 建议一键补齐含 600×650 洗烘叠放、搓衣台与扫地机上下水镂空位的防潮家政柜",
          "尚未配置陽台家政櫃 · 建議一鍵補齊洗烘疊放＋掃地機基站家政櫃",
          "バルコニー家事収納未配置・洗乾縦積み＋ロボット掃除機基地ユニットの追加を推奨",
        ),
    detail: tr(
      "Reserve dual 10A sockets + cold water tap + Ø50mm dedicated deep-seal floor drain inside the adjacent hand-wash bay (never behind the washer body), plus 450×550×600mm clear robot-dock alcove with 12mm water-inlet & drain tees.",
      "洗烘叠放净空宽 ≥640mm、高 ≥1750mm、深 ≥650mm；水电插座全部偏置在侧边手洗盆柜内（切忌留机身正后）；底部扫地机上下水基站预留宽 450×高 600mm 镂空位及四分角阀+防臭三通排水。",
      "洗烘疊放淨空闊 ≥640mm、高 ≥1750mm、深 ≥650mm；水電插座偏置在側邊手洗櫃；底部掃地機基站預留 450×600mm 鏤空位。",
      "洗濯機・乾燥機の給排水とコンセントは本体背面を避け隣接シンク下へ偏置し、ロボット掃除機基地は幅450×高600mmの開口を確保します。",
    ),
    standardRef: "洗烘叠放 600×650mm + 扫地机上下水预埋",
    focus3D: focusForSpace(fp, balconyRoom, balconyCab, 1.05, 4.6),
    cabinetId: balconyCab?.id,
  });

  // 7. Bathroom Floating Vanity + Wall-Drain + Wall-Hung Toilet & Wet/Dry Curb
  const hasWallToilet = Boolean(bathCab?.bathOptions?.wallHungToilet);
  const hasCurb = Boolean(bathCab?.bathOptions?.wetDryShowerCurb);
  const bathStatus: AuditStatus =
    bathCab && bathCab.material === "plywood_multi"
      ? hasWallToilet && hasCurb
        ? "pass"
        : "warn"
      : "warn";
  checks.push({
    id: "bath_vanity_wall_toilet",
    space: "bathroom",
    roomId: bathRoom?.id ?? "bath",
    roomName: bathRoom?.name ?? tr("Bathroom", "卫生间", "浴室", "バスルーム"),
    status: bathStatus,
    title: tr("Floating Bath Vanity, Wall-Drain & Wall-Hung Toilet", "浴室悬浮柜墙排避让 + 壁挂马桶假墙/干湿分离", "浴室懸浮櫃牆排避讓 + 壁掛馬桶假牆/乾濕分離", "フロート洗面・壁排水・壁掛けトイレ診断"),
    summary: bathCab
      ? tr(
          `Floating vanity (${bathCab.widthMm}mm) · Wall-hung toilet: ${hasWallToilet ? "Enabled (concealed cistern + access plate)" : "Off"} · Shower curb: ${hasCurb ? "Enabled" : "Off"}`,
          `已配悬浮浴室柜 + 镜柜（${bathCab.widthMm}mm）· 壁挂马桶假墙：${hasWallToilet ? "已开启预览" : "未勾选"} · 干湿挡水条：${hasCurb ? "已开启" : "未勾选"}`,
          `已配懸浮浴室櫃 + 鏡櫃（${bathCab.widthMm}mm）· 壁掛馬桶：${hasWallToilet ? "已開啟" : "未勾選"} · 乾濕擋水條：${hasCurb ? "已開啟" : "未勾選"}`,
          `フロート洗面 ${bathCab.widthMm}mm・壁掛けトイレ：${hasWallToilet ? "有効" : "無効"}・シャワー止水縁：${hasCurb ? "有効" : "無効"}`,
        )
      : tr(
          "No floating bath vanity yet · Add moisture-resistant vanity + illuminated mirror cabinet + optional wall-hung toilet",
          "尚未配置浴室悬浮柜 + 镜柜 · 建议一键添加到卫生间并预览墙排避让、下沿感应灯带与壁挂马桶假墙",
          "尚未配置浴室懸浮櫃 + 鏡櫃 · 建議一鍵添加並預覽壁掛馬桶假牆與乾濕分離",
          "フロート洗面＋ミラーキャビネット未配置・壁排水回避・壁掛けトイレプレビュー付きで追加推奨",
        ),
    detail: tr(
      "Mount floating vanity 300mm off floor on solid/reinforced wall with wall-drain S-trap clearance and IP44 bottom sensor LED. Wall-hung toilet requires a 180–200mm concealed-cistern false wall, front flush inspection plate, and pre-embedded shower curb before tiling.",
      "悬浮浴室柜离地 300mm 方便扫地机清扫且需实心承重墙/加固木工板，改墙排下水后抽屉U型避让更整洁；壁挂马桶需砌 180–200mm 隐藏水箱假墙并留正面冲水检修面板，淋浴区预埋石材挡水条实现真干湿分离。",
      "懸浮浴室櫃離地 300mm 需實心牆加固並改牆排下水；壁掛馬桶需砌 180–200mm 假牆留檢修面板，淋浴區預埋擋水條。",
      "フロート洗面は床から300mm浮かせ壁排水＋IP44下端LEDを採用。壁掛けトイレはライニング壁180–200mmと点検パネル・止水縁を事前施工します。",
    ),
    standardRef: "CJJ/T 299 卫浴墙排与隐藏式水箱假墙工艺",
    focus3D: focusForSpace(fp, bathRoom, bathCab, 1.0, 4.0),
    cabinetId: bathCab?.id,
  });

  const counts = {
    pass: checks.filter((c) => c.status === "pass").length,
    warn: checks.filter((c) => c.status === "warn").length,
    risk: checks.filter((c) => c.status === "risk").length,
  };
  const score = Math.round(
    (checks.reduce((s, c) => s + (c.status === "pass" ? 100 : c.status === "warn" ? 72 : 35), 0)) /
      Math.max(1, checks.length),
  );

  return {
    ergonomics,
    score,
    counts,
    checks,
  };
}
