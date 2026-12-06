// 设备 → 点位（确定性规则，不靠模型）：由家具摆放、房间类型和需求单推出插座、开关、灯和专线设备的位置。
// 点位挂在墙上（房间、墙段、沿墙距离、离地高度），避开门洞、窗、靠墙家具和假定的淋浴区。高度和负荷都是示意值。
import { roomInterior, windowFor } from "../geometry";
import { pointInPolygon } from "../layout";
import type { PetHomeSettings } from "../petHome";
import type { CatalogItem, Floorplan, I18n, Placement, Pt, Room } from "../types";
import { tr, type CircuitClass, type DeviceKind } from "./labels";
import type { ManualPointKind } from "./manualTypes";
import type { ResolvedElectric } from "./settings";
import { along, dist, doorsOf, project, toSegment, wallAt, wallIndex, type DoorOnWall, type Wall, type WallIndex } from "./walls";
import { MEP_WALL_BOX_SPECS, isBoxContainedInSolidSpan } from "../mep/wallSpans";

export const CEILING_FIXTURE_DROP_M = 0.16; // 吸顶灯/筒灯/排气扇/吸顶AP 安装高度低于天花顶板 160mm，严格位于顶面线管下方

export type ElecPoint = {
  id: string;
  device: DeviceKind;
  cls: CircuitClass;
  roomId: string;
  roomName?: I18n;
  at: Pt; // 墙上的点（墙线上）或天花上的点
  h: number; // 离地高度（米）
  mount: "wall" | "ceiling";
  wall?: number; // 房间多边形的边序号
  s?: number; // 沿墙距离（米）
  loadW: number; // 设计负荷（瓦，示意）
  reason: I18n;
  forUid?: string; // 为哪件家具生成
  neutral?: boolean; // 开关盒带零线（智能预留）
  serves?: string; // 开关：控制哪个房间的灯
  circuitId?: string;
  /** Item #160: Auto-generated vs user-added manual point */
  source?: "auto" | "manual";
  manualKind?: ManualPointKind;
  customLabel?: string;
  note?: string;
  overridden?: boolean;
  switchGroupId?: string;
};
export type Skipped = { device: DeviceKind; roomId: string; reason: I18n };

const R = {
  bedSide: tr("Bedside socket above the nightstand", "床头插座，在床头柜面以上", "床頭插座，喺床頭櫃面以上", "ベッドサイドのコンセント（ナイトテーブルの上）"),
  sofaEnd: tr("Socket at the sofa end for a lamp or charger", "沙发端头插座，给落地灯或充电用", "梳化側插座，俾落地燈或者充電用", "ソファ横のコンセント（照明・充電用）"),
  tv: tr("TV wall socket group just above the TV cabinet", "电视墙插座组，在电视柜面以上", "電視牆插座組，喺電視櫃面以上", "テレビボードの上のテレビ用コンセント"),
  desk: tr("Desk-top sockets above the desk surface", "书桌插座，在桌面以上", "書枱插座，喺枱面以上", "デスク天板の上のコンセント"),
  lamp: tr("Socket near a plug-in lamp", "台灯、落地灯就近插座", "枱燈、落地燈就近插座", "スタンド照明の近くのコンセント"),
  switch: tr("Switch on the latch side of the door, 1.3 m high", "门锁一侧开关，离地 1.3m", "門鎖嗰邊嘅燈掣，離地 1.3m", "ドアの取っ手側のスイッチ（高さ1.3m）"),
  switchOutside: tr("Bathroom light switch outside the door", "浴室灯开关装在门外", "浴室燈掣裝喺門外", "浴室の照明スイッチは扉の外"),
  doorSocket: tr("Socket by the door for a vacuum cleaner", "门边插座，吸尘器用", "門邊插座，吸塵機用", "掃除機用の入口付近のコンセント"),
  counter: tr("Counter socket 1.1 m high, clear of the sink and hob (assumed counter layout)", "台面插座，离地 1.1m，避开水槽和灶台（按假定的橱柜布局）", "枱面插座，離地 1.1m，避開星盆同爐頭（按假定嘅廚櫃佈局）", "カウンター上のコンセント（高さ1.1m、シンクとコンロを避ける。想定のキッチン配置）"),
  hood: tr("Cooker hood above the hob", "油烟机，在灶台上方", "抽油煙機，喺爐頭上面", "コンロ上のレンジフード"),
  hob: tr("Dedicated circuit for an induction hob; remove it in the brief if you cook with gas", "电磁炉专线；用燃气灶可在需求单里去掉", "電磁爐專線；用煤氣爐可以喺需求單度剔走", "IHコンロ専用回路（ガスコンロなら要望から外してください）"),
  oven: tr("Dedicated circuit for a built-in oven", "嵌入式烤箱专线", "嵌入式焗爐專線", "ビルトインオーブン専用回路"),
  fridge: tr("Fridge socket, low on the side wall", "冰箱插座，侧墙低位", "雪櫃插座，側牆低位", "冷蔵庫用コンセント（側壁の低い位置）"),
  underSink: tr("Socket in the sink cabinet", "水槽下柜插座", "星盆下櫃插座", "シンク下のコンセント"),
  mirror: tr("Mirror light or mirror cabinet on the door side, away from the shower", "镜前灯或镜柜，靠门一侧，远离淋浴区", "鏡前燈或者鏡櫃，近門嗰邊，遠離淋浴區", "入口側のミラーライト・ミラーキャビネット（シャワーから離す）"),
  fan: tr("Exhaust fan above the shower end", "排气扇，在淋浴一端上方", "抽氣扇，喺淋浴嗰邊上面", "シャワー側の換気扇"),
  storage: tr("Dedicated circuit for a storage water heater, mounted high", "储水式热水器专线，高位安装", "儲水式熱水爐專線，高位安裝", "貯湯式給湯器の専用回路（高所設置）"),
  instant: tr("Dedicated circuit for an instant water heater (high power)", "即热式热水器专线（功率大）", "即熱式熱水爐專線（功率大）", "瞬間式給湯器の専用回路（大電力）"),
  washer: tr("Washing machine socket, 1.2 m high; use a weatherproof cover outdoors", "洗衣机插座，离地 1.2m；户外要用防水盖", "洗衣機插座，離地 1.2m；戶外要用防水蓋", "洗濯機用コンセント（高さ1.2m、屋外は防水カバー）"),
  dryer: tr("Dryer socket above the washer (stacked)", "烘干机插座，在洗衣机上方（叠放）", "乾衣機插座，喺洗衣機上面（疊放）", "乾燥機用コンセント（洗濯機の上に積み重ね）"),
  rack: tr("Ceiling power for an electric drying rack", "电动晾衣架天花电源", "電動晾衫架天花電源", "電動物干しの天井電源"),
  light: tr("Ceiling light", "顶灯", "天花燈", "シーリングライト"),
  curtain: tr("Power at one end of the curtain box for a motorised curtain", "窗帘盒一端预留电动窗帘电源", "窗簾盒一邊預留電動窗簾電源", "カーテンボックスの端に電動カーテン用電源"),
  doorbell: tr("Power for a video doorbell or smart lock by the entrance", "入户门旁预留可视门铃 / 智能门锁电源", "大門旁預留視像門鐘 / 智能門鎖電源", "玄関横にドアホン・スマートロック用電源"),
  data: tr("Network point (Cat6 low-voltage run from weak-current box)", "网口（六类网线独立弱电通道）", "網絡插座（六類網線獨立弱電通道）", "LANコンセント（弱電ボックスからのCat6配線）"),
  thermostat: tr("Wall thermostat for ducted air-con, 1.4 m high near door", "风管机墙面温控面板，离地 1.4m，靠门安装", "風管機牆面溫控面板，離地 1.4m，近門安裝", "ダクト式エアコンの壁面リモコン（高さ1.4m）"),
  flueValve: tr("Kitchen flue check valve at 2.35 m (above ceiling keel to prevent odor backflow)", "厨房公共烟道止逆阀，离地 2350mm（吊顶龙骨上方防倒烟）", "廚房公共煙道止逆閥，離地 2350mm", "キッチン排気逆止弁（高さ2350mm）"),
  smartToilet: tr("Smart toilet IP44 splash-proof socket at 400 mm, clear of shower spray", "智能马桶防溅盒插座，离地 400mm，避开淋浴花洒直喷", "智能馬桶防濺盒插座，離地 400mm", "温水便座用防滴コンセント（高さ400mm）"),
  gasHeater: tr("Gas water heater 220V power & gas valve at 1450 mm (GB 55009 exterior flue)", "燃气热水器电源与燃气阀位，离地 1450mm（GB 55009 强排直通室外）", "燃氣熱水爐電源與燃氣閥位，離地 1450mm", "ガス給湯器電源・ガス栓（高さ1450mm）"),
  petLitterSocket: tr("Auto litter-box IP44 splash socket at 350 mm with concealed chew-proof cable channel", "自动猫砂盆防溅插座 · 距地 350mm · 走隐蔽防咬线槽", "自動貓砂盆防濺插座 · 離地 350mm · 走隱蔽防咬線槽", "自動猫トイレ防滴コンセント（高さ350mm・防噛配線）"),
  petFeedSocket: tr("Pet water/feeder anti-chew low socket at 300 mm with splash cover (≥ 1.5 m from litter box)", "自动饮水/喂食防咬低位插座 · 距地 300mm · 配防溅盖板与防咬线槽", "自動飲水/餵食防咬低位插座 · 離地 300mm · 配防濺蓋板", "自動給水・給餌器 防噛低位コンセント（高さ300mm・防滴）"),
  petDryerSocket: tr("Pet dryer box / fur HEPA purifier 10A socket at 350 mm with safety shutters", "宠物烘干箱/除毛净化器专用插座 · 距地 350mm · 防毛絮安全门", "寵物烘乾箱/除毛淨化器專用插座 · 離地 350mm", "ペット乾燥・除毛空気清浄機コンセント（高さ350mm）"),
};

function acReason(btu: number, exterior: boolean): I18n {
  return tr(
    `Dedicated socket beside the split air-con indoor unit (about ${btu} BTU, sample sizing)${exterior ? "; on an exterior wall to keep the pipe run short" : ""}`,
    `分体空调室内机旁专用插座（约 ${btu} BTU，示意）${exterior ? "；在外墙上，冷媒管短" : ""}`,
    `分體冷氣室內機旁專用插座（約 ${btu} BTU，示意）${exterior ? "；喺外牆，雪種喉短" : ""}`,
    `壁掛けエアコン横の専用コンセント（約${btu} BTU、目安）${exterior ? "。外壁側で配管が短い" : ""}`,
  );
}

/** 分体空调制冷量（示意，热带取高值）和输入功率 = 制冷量 ÷ 能效比 3.2 */
export function acSizing(area: number) {
  const btu = area <= 12 ? 9000 : area <= 18 ? 12000 : area <= 25 ? 18000 : 24000;
  return { btu, loadW: Math.round((btu * 0.293) / 3.2 / 10) * 10 };
}

type Blocker = { wall: Wall; s0: number; s1: number; bottom: number; top: number };
type Backed = { p: Placement; it: CatalogItem; wall: Wall; s: number; side: number };
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** 靠墙家具背后是哪段墙、家具中心投影到墙上的位置、家具右手方向和墙方向是否一致 */
function furnitureWall(p: Placement, it: CatalogItem, walls: Wall[]) {
  const rad = (p.rot * Math.PI) / 180;
  const back = { x: p.x - (Math.sin(rad) * it.d) / 2, z: p.z - (Math.cos(rad) * it.d) / 2 };
  let best: Wall | undefined;
  let bestD = 0.25;
  for (const w of walls) {
    const d = toSegment(w, back);
    if (d < bestD) [best, bestD] = [w, d];
  }
  if (!best) return null;
  const right = { x: Math.cos(rad), z: -Math.sin(rad) };
  return { wall: best, s: project(best, p).s, side: Math.sign(right.x * best.u.x + right.z * best.u.z) || 1 };
}

export function electricPoints(
  fp: Floorplan,
  placements: Placement[],
  lookup: (id: string) => CatalogItem | undefined,
  s: ResolvedElectric,
  idx: WallIndex = wallIndex(fp),
  petHome?: PetHomeSettings,
  reservedWallBoxes: Array<{ roomId: string; wallIndex?: number; s?: number; h: number; widthM: number; heightM: number }> = [],
) {
  const H = s.ceilingH;
  const rooms = fp.rooms.filter((r) => r.id !== s.shelterRoomId);
  const wallsOf = (id: string) => idx.byRoom.get(id) ?? [];
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const points: ElecPoint[] = [];
  const skipped: Skipped[] = [];
  const blockers: Blocker[] = [];
  const doors = new Map(rooms.map((r) => [r.id, doorsOf(fp, idx, r.id)]));
  let seq = 0;

  // ---------- 不能放点的地方 ----------
  for (const r of rooms) for (const d of doors.get(r.id)!) blockers.push({ wall: d.wall, s0: d.s - 0.55, s1: d.s + 0.55, bottom: 0, top: 2.35 });
  for (const rb of reservedWallBoxes) {
    if (rb.wallIndex === undefined || rb.s === undefined) continue;
    const rw = wallAt(idx, rb.roomId, rb.wallIndex);
    if (!rw) continue;
    blockers.push({
      wall: rw,
      s0: rb.s - rb.widthM / 2 - 0.08,
      s1: rb.s + rb.widthM / 2 + 0.08,
      bottom: Math.max(0, rb.h - rb.heightM / 2 - 0.06),
      top: rb.h + rb.heightM / 2 + 0.06,
    });
  }
  const windows = new Map<string, { wall: Wall; s0: number; s1: number }>();
  for (const r of rooms) {
    const win = windowFor(r, fp);
    const wall = win && wallsOf(r.id).find((w) => toSegment(w, win.a) < 0.05 && toSegment(w, win.b) < 0.05);
    if (!win || !wall) continue;
    const [s0, s1] = [project(wall, win.a).s, project(wall, win.b).s].sort((a, b) => a - b);
    windows.set(r.id, { wall, s0, s1 });
    blockers.push({ wall, s0: s0 - 0.05, s1: s1 + 0.05, bottom: win.sill - 0.05, top: win.sill + win.height + 0.05 });
  }
  const backed: Backed[] = [];
  for (const p of placements) {
    const it = lookup(p.itemId);
    if (!it?.wallAligned || p.roomId === s.shelterRoomId) continue;
    const fw = furnitureWall(p, it, wallsOf(p.roomId));
    if (!fw) continue;
    backed.push({ p, it, ...fw });
    // 书桌、桌子下面是空的，背后可以有低位插座；插电宠物设备背后的专属防溅低位插座不自遮挡
    const isPoweredPet = it.category === "pet_litter_auto" || it.category === "pet_water_auto" || it.category === "pet_feeder_auto";
    if (it.shape !== "desk" && it.shape !== "table" && !isPoweredPet) blockers.push({ wall: fw.wall, s0: fw.s - it.w / 2 - 0.05, s1: fw.s + it.w / 2 + 0.05, bottom: 0, top: it.h + 0.05 });
  }
  // 卫生间没有标淋浴位置：假定在离门最远的一端，那一带不放低位点
  const shower = new Map<string, { door: Pt; reach: number }>();
  for (const r of rooms) {
    const d = r.kind === "bathroom" ? doors.get(r.id)![0] : undefined;
    if (d) shower.set(r.id, { door: d.at, reach: Math.max(...r.polygon.map((p) => dist(p, d.at))) });
  }
  const inShower = (roomId: string, p: Pt) => {
    const sh = shower.get(roomId);
    return !!sh && dist(p, sh.door) > 0.6 * sh.reach;
  };

  function deviceEnvelope(device: DeviceKind): { widthM: number; heightM: number; marginM: number } {
    if (device === "water_heater") {
      const spec = s.waterHeater === "storage" ? MEP_WALL_BOX_SPECS.water_heater_storage : MEP_WALL_BOX_SPECS.water_heater_instant;
      return { widthM: spec.widthM, heightM: spec.heightM, marginM: spec.minMarginM };
    }
    if (device === "gas_valve") {
      return { widthM: MEP_WALL_BOX_SPECS.gas_heater.widthM, heightM: MEP_WALL_BOX_SPECS.gas_heater.heightM, marginM: MEP_WALL_BOX_SPECS.gas_heater.minMarginM };
    }
    if (device === "tv") {
      return { widthM: MEP_WALL_BOX_SPECS.dual_media.widthM, heightM: MEP_WALL_BOX_SPECS.dual_media.heightM, marginM: MEP_WALL_BOX_SPECS.dual_media.minMarginM };
    }
    return { widthM: MEP_WALL_BOX_SPECS.plate86.widthM, heightM: MEP_WALL_BOX_SPECS.plate86.heightM, marginM: MEP_WALL_BOX_SPECS.plate86.minMarginM };
  }

  function free(
    w: Wall,
    at: number,
    h: number,
    ignoreShower = false,
    env: { widthM: number; heightM: number; marginM: number } = { widthM: 0.096, heightM: 0.104, marginM: 0.05 },
  ) {
    const halfW = env.widthM / 2;
    if (at < Math.max(0.15, halfW + env.marginM) || at > w.len - Math.max(0.15, halfW + env.marginM)) return false;
    if (!isBoxContainedInSolidSpan(fp, w, at, h, env.widthM, env.heightM, env.marginM).valid) return false;
    if (blockers.some((b) => b.wall === w && at + halfW >= b.s0 && at - halfW <= b.s1 && h >= b.bottom && h <= b.top)) return false;
    if (!ignoreShower && h < 1.8 && inShower(w.roomId, along(w, at))) return false;
    return !points.some((q) => q.mount === "wall" && q.roomId === w.roomId && q.wall === w.index && Math.abs(q.s! - at) < 0.2 && Math.abs(q.h - h) < 0.3);
  }

  // alt：首选高度放不下时的备选高度（例如床靠窗时，床头插座降到窗台以下）
  type Want = { device: DeviceKind; cls: CircuitClass; wall: Wall; s: number; h: number; alt?: number[]; loadW: number; reason: I18n; forUid?: string; maxShift?: number; ignoreShower?: boolean; quiet?: boolean };
  function place(o: Want): ElecPoint | null {
    const env = deviceEnvelope(o.device);
    const steps = Math.round((o.maxShift ?? 1.2) / 0.05);
    for (const h of [o.h, ...(o.alt ?? [])]) for (let k = 0; k <= steps; k++) {
      for (const sign of k === 0 ? [0] : [1, -1]) {
        const at = o.s + sign * k * 0.05;
        if (!free(o.wall, at, h, o.ignoreShower, env)) continue;
        const pt: ElecPoint = {
          id: `e${++seq}`, device: o.device, cls: o.cls, roomId: o.wall.roomId,
          roomName: roomById.get(o.wall.roomId)?.name,
          at: { x: r3(along(o.wall, at).x), z: r3(along(o.wall, at).z) },
          h, mount: "wall", wall: o.wall.index, s: r3(at), loadW: o.loadW, reason: o.reason,
          ...(o.forUid ? { forUid: o.forUid } : {}),
        };
        points.push(pt);
        return pt;
      }
    }
    if (!o.quiet) skipped.push({ device: o.device, roomId: o.wall.roomId, reason: o.reason });
    return null;
  }
  function ceiling(device: DeviceKind, cls: CircuitClass, roomId: string, at: Pt, loadW: number, reason: I18n) {
    // Ceiling lamp / rosette / fan fixture plane sits 160mm below structural slab so overhead conduits (H-0.045m)
    // ALWAYS run strictly above fixtures and drop strictly downward (conduitY > lampY).
    const lampH = r3(Math.max(1.9, H - CEILING_FIXTURE_DROP_M));
    const pt: ElecPoint = {
      id: `e${++seq}`, device, cls, roomId,
      roomName: roomById.get(roomId)?.name,
      at: { x: r3(at.x), z: r3(at.z) },
      h: lampH,
      mount: "ceiling", loadW, reason,
    };
    points.push(pt);
    return pt;
  }
  /** 墙上可用长度（按 0.1m 步长数空位） */
  const freeLen = (w: Wall, h: number) => {
    let n = 0;
    for (let at = 0.2; at <= w.len - 0.2; at += 0.1) if (free(w, at, h)) n++;
    return n / 10;
  };

  // ---------- 家具带出的插座 ----------
  for (const { p, it, wall, s: centre, side } of backed) {
    const at = (lx: number) => centre + side * lx;
    if (it.shape === "bed") {
      for (const sign of [-1, 1]) place({ device: "socket", cls: "general", wall, s: at(sign * (it.w / 2 + 0.22)), h: 0.7, alt: [0.3], loadW: 150, reason: R.bedSide, forUid: p.uid, maxShift: 0.6 });
    } else if (it.shape === "sofa") {
      for (const sign of [-1, 1]) place({ device: "socket", cls: "general", wall, s: at(sign * (it.w / 2 + 0.15)), h: 0.3, loadW: 150, reason: R.sofaEnd, forUid: p.uid, maxShift: 0.6, quiet: true });
    } else if (it.category === "tv_cabinet") {
      place({ device: "tv", cls: "general", wall, s: centre, h: r3(it.h + 0.2), alt: [0.3], loadW: 400, reason: R.tv, forUid: p.uid, maxShift: 1.2 });
    } else if (it.shape === "desk") {
      place({ device: "desk", cls: "general", wall, s: at(it.w / 2 - 0.3), h: r3(it.h + 0.15), alt: [0.3], loadW: it.electric ? 450 : 300, reason: R.desk, forUid: p.uid, maxShift: 0.5 });
    }
  }

  // ---------- 开关和门边插座 ----------
  const primaryDoor = (r: Room): DoorOnWall | undefined => {
    const ds = doors.get(r.id)!.filter((d) => d.other?.roomId !== s.shelterRoomId);
    return ds.find((d) => !d.other) ?? ds.find((d) => !["bathroom", "balcony"].includes(roomById.get(d.other!.roomId)?.kind ?? "")) ?? ds[0];
  };
  const switches = new Map<string, ElecPoint>();
  for (const r of rooms) {
    const d = primaryDoor(r);
    if (!d) continue;
    const outside = r.kind === "bathroom" && !!d.other;
    const wall = outside ? d.other! : d.wall;
    const ds = outside ? project(wall, d.at).s : d.s;
    const first = wall.len - ds >= ds ? 1 : -1;
    const reason = outside ? R.switchOutside : R.switch;
    // 门锁一侧优先；门旁墙太短就绕到离门最近的转角另一面墙上
    const tries = [{ wall, s: ds + first * 0.65 }, { wall, s: ds - first * 0.65 }];
    const ws = wallsOf(wall.roomId);
    const k = ws.indexOf(wall);
    const corners = [ws[(k + 1) % ws.length], ws[(k + ws.length - 1) % ws.length]].filter((w) => w && w !== wall).map((w) => {
      const atStart = dist(w.a, wall.a) < 0.05 || dist(w.a, wall.b) < 0.05;
      const at = atStart ? 0.25 : w.len - 0.25;
      return { wall: w, s: at, d: dist(atStart ? w.a : w.b, d.at) };
    }).sort((a, b) => a.d - b.d);
    tries.push(...corners);
    const sw = tries.reduce<ElecPoint | null>((got, t) => got ?? place({ device: "switch", cls: "lighting", wall: t.wall, s: t.s, h: 1.3, loadW: 0, reason, maxShift: 0.35, quiet: true }), null);
    if (!sw) {
      skipped.push({ device: "switch", roomId: r.id, reason });
      continue;
    }
    sw.serves = r.id;
    if (s.smartLevel !== "none") sw.neutral = true;
    switches.set(r.id, sw);
    if (r.kind === "bedroom" || r.kind === "living" || r.kind === "study" || (r.kind === "other" && r.area >= 6))
      place({ device: "socket", cls: "general", wall: wallAt(idx, sw.roomId, sw.wall)!, s: sw.s!, h: 0.3, loadW: 150, reason: R.doorSocket, maxShift: 0.6 });
  }

  // ---------- 分体空调 ----------
  for (const id of s.acRooms) {
    const r = roomById.get(id);
    if (!r) continue;
    const { btu, loadW } = acSizing(r.area);
    const bedWalls = new Set(backed.filter((b) => b.it.shape === "bed" && b.p.roomId === id).map((b) => b.wall));
    let best: { wall: Wall; at: number; score: number } | null = null;
    for (const w of wallsOf(id)) {
      if (w.len < 1.3) continue;
      for (let c = 0.6; c <= w.len - 0.6; c += 0.1) {
        if (![-0.45, 0, 0.45].every((off) => free(w, c + off, 2.3, true))) continue;
        // 外墙优先（冷媒管短），不在床头墙上（不直吹床头），尽量居中
        const score = -2 * w.exterior + (bedWalls.has(w) ? 3 : 0) + 0.1 * Math.abs(c - w.len / 2);
        if (!best || score < best.score) best = { wall: w, at: c, score };
      }
    }
    const reason = acReason(btu, (best?.wall.exterior ?? 0) > 0.5);
    if (!best) {
      skipped.push({ device: "ac", roomId: id, reason });
      continue;
    }
    blockers.push({ wall: best.wall, s0: best.at - 0.5, s1: best.at + 0.5, bottom: 2.1, top: H });
    const dir = best.at + 0.65 <= best.wall.len - 0.15 ? 1 : -1;
    place({ device: "ac", cls: "ac", wall: best.wall, s: best.at + dir * 0.65, h: 2.2, loadW, reason, maxShift: 0.3, ignoreShower: true });
    if (s.acType === "ducted") {
      const sw = switches.get(id);
      const swWall = sw && wallAt(idx, id, sw.wall);
      if (swWall && sw) {
        place({ device: "thermostat", cls: "ac", wall: swWall, s: sw.s! + 0.25, h: 1.4, loadW: 10, reason: R.thermostat, maxShift: 0.6, quiet: true });
      }
    }
  }

  // ---------- 厨房 ----------
  for (const r of rooms.filter((x) => x.kind === "kitchen")) {
    const walls = wallsOf(r.id).filter((w) => w.len >= 1.5);
    const counter = walls.map((w) => ({ w, free: freeLen(w, 1.1) })).sort((a, b) => b.free - a.free)[0]?.w;
    if (!counter) continue;
    const sinkS = counter.len / 3;
    const hobS = (counter.len * 2) / 3;
    let placed = 0;
    for (let at = 0.45; at <= counter.len - 0.45 && placed < 4; at += 1.2) {
      if (Math.abs(at - sinkS) < 0.35 || Math.abs(at - hobS) < 0.35) continue;
      if (place({ device: "counter", cls: "kitchen", wall: counter, s: at, h: 1.1, loadW: 800, reason: R.counter, maxShift: 0.3, quiet: true })) placed++;
    }
    if (!placed) place({ device: "counter", cls: "kitchen", wall: counter, s: (sinkS + hobS) / 2, h: 1.1, loadW: 800, reason: R.counter, maxShift: 0.5 });
    place({ device: "hood", cls: "kitchen", wall: counter, s: hobS, h: 2.1, loadW: 200, reason: R.hood, maxShift: 0.4 });
    place({ device: "flue_valve", cls: "kitchen", wall: counter, s: Math.min(counter.len - 0.25, hobS + 0.3), h: Math.min(r3(H - 0.15), 2.35), loadW: 0, reason: R.flueValve, maxShift: 0.6, quiet: true });
    if (s.waterHeater === "gas") {
      const gasWalls = [...wallsOf(r.id)].sort((a, b) => b.exterior - a.exterior || b.len - a.len);
      for (const gw of gasWalls) {
        const placedGas = place({
          device: "gas_valve",
          cls: "kitchen",
          wall: gw,
          s: Math.max(0.35, Math.min(gw.len - 0.35, gw.len * 0.25)),
          h: 1.45,
          loadW: 100,
          reason: R.gasHeater,
          maxShift: Math.max(0.8, gw.len),
          quiet: true,
        });
        if (placedGas) break;
      }
    }
    if (s.kitchen.includes("hob")) place({ device: "hob", cls: "hob", wall: counter, s: hobS, h: 0.5, loadW: 4000, reason: R.hob, maxShift: 0.4 });
    if (s.kitchen.includes("oven")) place({ device: "oven", cls: "oven", wall: counter, s: hobS + 0.6, h: 0.5, loadW: 2500, reason: R.oven, maxShift: 0.4 });
    if (s.kitchen.includes("dishwasher")) place({ device: "dishwasher", cls: "kitchen", wall: counter, s: sinkS - 0.35, h: 0.5, loadW: 1800, reason: R.underSink, maxShift: 0.3 });
    if (s.kitchen.includes("purifier")) place({ device: "purifier", cls: "kitchen", wall: counter, s: sinkS, h: 0.5, loadW: 50, reason: R.underSink, maxShift: 0.3 });
    if (s.kitchen.includes("disposer")) place({ device: "disposer", cls: "kitchen", wall: counter, s: sinkS + 0.35, h: 0.5, loadW: 500, reason: R.underSink, maxShift: 0.3 });
    // 冰箱：和台面墙相邻的那段墙，靠转角
    const all = wallsOf(r.id);
    const k = all.indexOf(counter);
    const side = [all[(k + 1) % all.length], all[(k + all.length - 1) % all.length]].filter((w) => w !== counter).sort((a, b) => b.len - a.len)[0];
    if (side) {
      const nearStart = dist(side.a, counter.b) < 0.05 || dist(side.a, counter.a) < 0.05;
      place({ device: "fridge", cls: "kitchen", wall: side, s: nearStart ? 0.4 : side.len - 0.4, h: 0.3, loadW: 200, reason: R.fridge, maxShift: 0.8 });
    }
  }

  // ---------- 卫生间 ----------
  for (const r of rooms.filter((x) => x.kind === "bathroom")) {
    const walls = wallsOf(r.id);
    const sh = shower.get(r.id);
    const doorWall = doors.get(r.id)![0]?.wall;
    if (sh) {
      const mirror = walls.filter((w) => w !== doorWall).map((w) => {
        const at = Math.max(0.5, Math.min(w.len - 0.5, project(w, sh.door).s));
        return { w, at, d: dist(along(w, at), sh.door) };
      }).sort((a, b) => a.d - b.d);
      mirror.reduce<ElecPoint | null>((got, m) => got ?? place({ device: "mirror", cls: "bathroom", wall: m.w, s: m.at, h: 1.6, loadW: 100, reason: R.mirror, maxShift: 0.5, quiet: true }), null)
        ?? skipped.push({ device: "mirror", roomId: r.id, reason: R.mirror });
      const far = r.polygon.reduce((a, b) => (dist(b, sh.door) > dist(a, sh.door) ? b : a));
      const inside = roomInterior(r.polygon);
      const fanAt = { x: far.x + (inside.x - far.x) * 0.4, z: far.z + (inside.z - far.z) * 0.4 };
      ceiling("fan", "lighting", r.id, pointInPolygon(fanAt, r.polygon) ? fanAt : inside, 30, R.fan);
      // Smart toilet waterproof splash-box socket at 400mm on dry side away from shower direct spray
      const dryWall = walls.filter((w) => w !== doorWall).sort((a, b) => dist(along(a, a.len / 2), sh.door) - dist(along(b, b.len / 2), sh.door))[0];
      if (dryWall) {
        const dryS = Math.max(0.3, Math.min(dryWall.len - 0.3, project(dryWall, sh.door).s + 0.35));
        place({ device: "smart_toilet", cls: "bathroom", wall: dryWall, s: dryS, h: 0.4, loadW: 1200, reason: R.smartToilet, maxShift: 0.8, quiet: true });
      }
    }
    if (s.waterHeater === "storage" || s.waterHeater === "instant") {
      const target = sh?.door ?? roomInterior(r.polygon);
      const rankedWalls = [...walls].sort((a, b) => dist(along(b, b.len / 2), target) - dist(along(a, a.len / 2), target));
      const whReason = s.waterHeater === "storage" ? R.storage : R.instant;
      const whH = s.waterHeater === "storage" ? 1.9 : 1.8;
      const whLoad = s.waterHeater === "storage" ? 2500 : 4500;
      let whPlaced: ElecPoint | null = null;
      for (const wall of rankedWalls) {
        whPlaced = place({
          device: "water_heater",
          cls: "water_heater",
          wall,
          s: wall.len / 2,
          h: whH,
          loadW: whLoad,
          reason: whReason,
          maxShift: Math.max(0.8, wall.len),
          ignoreShower: true,
          quiet: true,
        });
        if (whPlaced) break;
      }
      if (!whPlaced) skipped.push({ device: "water_heater", roomId: r.id, reason: whReason });
    }
  }

  // ---------- 洗衣：和厨房相邻的阳台 / 工作露台，没有就放厨房 ----------
  const kitchens = rooms.filter((x) => x.kind === "kitchen").map((x) => x.id);
  const balconies = rooms.filter((x) => x.kind === "balcony");
  const laundry = balconies.find((b) => idx.shared.some((sp) => (sp.a.roomId === b.id && kitchens.includes(sp.b.roomId)) || (sp.b.roomId === b.id && kitchens.includes(sp.a.roomId))))
    ?? balconies[0] ?? rooms.find((x) => x.kind === "kitchen");
  if (laundry && s.laundry.length) {
    const doorWalls = new Set(doors.get(laundry.id)!.map((d) => d.wall));
    const wall = wallsOf(laundry.id).filter((w) => !doorWalls.has(w)).map((w) => ({ w, free: freeLen(w, 1.2) })).sort((a, b) => b.free - a.free)[0]?.w ?? wallsOf(laundry.id)[0];
    const at = wall ? wall.len / 2 : 0;
    if (wall && s.laundry.includes("washer")) place({ device: "washer", cls: "laundry", wall, s: at, h: 1.2, loadW: 2000, reason: R.washer, maxShift: 1 });
    if (wall && s.laundry.includes("dryer")) place({ device: "dryer", cls: "laundry", wall, s: at, h: 1.8, loadW: 2500, reason: R.dryer, maxShift: 1 });
    if (s.laundry.includes("rack")) ceiling("rack", "laundry", laundry.id, roomInterior(laundry.polygon), 200, R.rack);
  }

  // ---------- 智能预留 / 无线智能 ----------
  if (s.smartLevel !== "none") {
    for (const r of rooms.filter((x) => x.kind === "bedroom" || x.kind === "living")) {
      const win = windows.get(r.id);
      if (!win) continue;
      const end = win.s1 + 0.12 <= win.wall.len - 0.15 ? win.s1 + 0.12 : win.s0 - 0.12;
      place({ device: "curtain", cls: "general", wall: win.wall, s: end, h: r3(H - 0.12), loadW: 30, reason: R.curtain, maxShift: 0.3 });
    }
    const entrance = rooms.flatMap((r) => doors.get(r.id)!.filter((d) => !d.other))[0];
    if (entrance) {
      const first = entrance.wall.len - entrance.s >= entrance.s ? 1 : -1;
      [first, -first].reduce<ElecPoint | null>((got, dir) => got ?? place({ device: "doorbell", cls: "general", wall: entrance.wall, s: entrance.s + dir * 0.7, h: 1.5, loadW: 10, reason: R.doorbell, maxShift: 0.4, quiet: true }), null)
        ?? skipped.push({ device: "doorbell", roomId: entrance.wall.roomId, reason: R.doorbell });
    }
    // 网口挨着电视、书桌、床头插座；卧室没有床就放门边
    const anchors = points.filter((p) => p.device === "tv" || p.device === "desk" || (p.device === "socket" && p.reason === R.bedSide));
    const done = new Set<string>();
    for (const a of anchors) {
      const key = a.device === "socket" ? `bed:${a.forUid}` : a.id;
      if (done.has(key)) continue;
      const wall = wallAt(idx, a.roomId, a.wall);
      if (wall && place({ device: "data", cls: "data", wall, s: a.s! + 0.25, h: a.h, alt: [0.3], loadW: 0, reason: R.data, forUid: a.forUid, maxShift: 0.4, quiet: true })) done.add(key);
    }
    for (const r of rooms.filter((x) => (x.kind === "bedroom" || x.kind === "living" || x.kind === "study") && !points.some((p) => p.device === "data" && p.roomId === x.id))) {
      const sw = switches.get(r.id);
      const wall = (sw && wallAt(idx, r.id, sw.wall)) ?? wallsOf(r.id).sort((a, b) => b.len - a.len)[0];
      const baseS = sw ? sw.s! + 0.35 : wall ? wall.len * 0.5 : 0.6;
      if (wall) place({ device: "data", cls: "data", wall, s: baseS, h: 0.3, loadW: 0, reason: R.data, maxShift: 0.8, quiet: true });
    }
  }

  // ---------- 顶灯：大房间（> 20㎡）沿长边放两盏 ----------
  for (const r of rooms) {
    const xs = r.polygon.map((p) => p.x), zs = r.polygon.map((p) => p.z);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const twin = r.area > 20 ? (x1 - x0 >= z1 - z0
      ? [{ x: x0 + (x1 - x0) / 4, z: (z0 + z1) / 2 }, { x: x1 - (x1 - x0) / 4, z: (z0 + z1) / 2 }]
      : [{ x: (x0 + x1) / 2, z: z0 + (z1 - z0) / 4 }, { x: (x0 + x1) / 2, z: z1 - (z1 - z0) / 4 }]) : [];
    const spots = twin.length && twin.every((p) => pointInPolygon(p, r.polygon)) ? twin : [roomInterior(r.polygon)];
    for (const at of spots) ceiling("light", "lighting", r.id, at, r.kind === "bathroom" ? 40 : 60, R.light);
  }

  // ---------- 带电家具（台灯、落地灯）1.6m 内没有插座就补一个（插电宠物设施走下方专属防溅/防咬点位） ----------
  for (const p of placements) {
    const it = lookup(p.itemId);
    if (!it?.electric || it.shape === "desk" || it.category.startsWith("pet_") || p.roomId === s.shelterRoomId) continue;
    const near = points.some((q) => q.roomId === p.roomId && q.cls === "general" && q.h < 1.3 && dist(q.at, p) < 1.6);
    if (near) continue;
    const wall = [...wallsOf(p.roomId)].sort((a, b) => toSegment(a, p) - toSegment(b, p))[0];
    if (wall) place({ device: "socket", cls: "general", wall, s: Math.max(0.2, Math.min(wall.len - 0.2, project(wall, p).s)), h: 0.3, loadW: 150, reason: R.lamp, forUid: p.uid, maxShift: 1 });
  }

  // ---------- Item #165: 宠物友好智能插电设备专属点位（非插电经典款不生成冗余插座） ----------
  const backedByUid = new Map(backed.map((b) => [b.p.uid, b]));
  const nearestWallFor = (p: Placement): { wall: Wall; s: number } | null => {
    const b = backedByUid.get(p.uid);
    if (b) return { wall: b.wall, s: Math.max(0.2, Math.min(b.wall.len - 0.2, b.s)) };
    const ws = wallsOf(p.roomId);
    if (!ws.length) return null;
    const w = [...ws].sort((a, b2) => toSegment(a, p) - toSegment(b2, p))[0];
    return { wall: w, s: Math.max(0.2, Math.min(w.len - 0.2, project(w, p).s)) };
  };

  // 1) 自动猫砂盆 ⚡ -> 距地 350mm 防溅盒插座 + 隐蔽防咬线槽
  for (const p of placements) {
    if (p.itemId !== "PET-LITTER-AUTO" || p.roomId === s.shelterRoomId) continue;
    const nw = nearestWallFor(p);
    if (!nw) continue;
    const roomKind = roomById.get(p.roomId)?.kind;
    const cls: CircuitClass = roomKind === "bathroom" ? "bathroom" : roomKind === "balcony" || roomKind === "laundry" ? "laundry" : "general";
    place({
      device: "pet_litter_socket",
      cls,
      wall: nw.wall,
      s: nw.s,
      h: 0.35,
      alt: [0.45, 0.3],
      loadW: 60,
      reason: R.petLitterSocket,
      forUid: p.uid,
      maxShift: 0.9,
      ignoreShower: false,
    });
  }

  // 2) 智能循环饮水机 ⚡ & 智能定时喂食器 ⚡ -> 距地 300mm 防咬低位插座（同房近邻 <0.95m 共享双联防溅位）
  const placedPetFeedSockets: { roomId: string; at: Pt }[] = [];
  for (const p of placements) {
    if ((p.itemId !== "PET-WATER-AUTO" && p.itemId !== "PET-FEEDER-AUTO") || p.roomId === s.shelterRoomId) continue;
    if (placedPetFeedSockets.some((f) => f.roomId === p.roomId && dist(f.at, p) < 0.95)) continue;
    const nw = nearestWallFor(p);
    if (!nw) continue;
    const roomKind = roomById.get(p.roomId)?.kind;
    const cls: CircuitClass = roomKind === "kitchen" ? "kitchen" : "general";
    const pt = place({
      device: "pet_feed_socket",
      cls,
      wall: nw.wall,
      s: nw.s,
      h: 0.3,
      alt: [0.35, 0.45],
      loadW: 40,
      reason: R.petFeedSocket,
      forUid: p.uid,
      maxShift: 0.9,
    });
    if (pt) placedPetFeedSockets.push({ roomId: p.roomId, at: pt.at });
  }

  // 3) 宠物烘干箱 / 宠物除毛空气净化器 ⚡（开启 petDryerOrPurifier 时自动按需预留 350mm 10A 专用插座）
  if (petHome?.enabled && petHome.petDryerOrPurifier) {
    const dryerRoom =
      rooms.find((r) => r.kind === "balcony") ??
      rooms.find((r) => r.kind === "living") ??
      rooms.find((r) => r.kind === "laundry") ??
      rooms[0];
    if (dryerRoom) {
      const ws = wallsOf(dryerRoom.id);
      const bestWall = [...ws].sort((a, b) => freeLen(b, 0.35) - freeLen(a, 0.35))[0];
      if (bestWall) {
        place({
          device: "pet_dryer_socket",
          cls: dryerRoom.kind === "balcony" || dryerRoom.kind === "laundry" ? "laundry" : "general",
          wall: bestWall,
          s: Math.max(0.25, Math.min(bestWall.len - 0.25, bestWall.len * 0.65)),
          h: 0.35,
          alt: [0.45, 0.3],
          loadW: 1200,
          reason: R.petDryerSocket,
          maxShift: 1.2,
          quiet: true,
        });
      }
    }
  }

  return { points, skipped, shower: [...shower.keys()] };
}
