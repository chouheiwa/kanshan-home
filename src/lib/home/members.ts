// 家庭成员：年龄段、行动能力、住家帮佣、睡哪间房，以及猫狗。只记这些，不记姓名、民族或宗教。
// 快速模板（三代同堂、有娃家庭……）只是预填成员表，用户可以再改。
// 规则（确定性，不靠模型）：床位够不够、长者的坐高和床高、助行器 / 轮椅的通道和回转空地、
// 儿童防倾倒和桌角、上下铺、学习桌、住家帮佣的房间、猫狗和面料。返回 ComplianceIssue（kind = household）。
import { findItem } from "./catalog";
import { footprint, pointInPolygon, type Rect } from "./layout";
import { fmtLen, fmtRoomLen } from "./units";
import { MEMBER_AGES, MOBILITY, type CatalogItem, type ComplianceIssue, type Floorplan, type Household, type I18n, type Member, type MemberAge, type Placement, type Room, type Units } from "./types";

const I = (en: string, hans: string, hant: string, ja: string): I18n => ({ en, "zh-Hans": hans, "zh-Hant": hant, ja });

// ---------- 成员表 ----------

/** 常住人数：填了成员表就数成员，否则用旧的「常住人数」 */
export const peopleOf = (h?: Household) => (h?.members?.length ? h.members.length : h?.people ?? 0);
/** 要坐餐桌、沙发的人数：婴儿不算 */
export const seatedOf = (h?: Household) => (h?.members?.length ? h.members.filter((m) => m.age !== "infant").length : h?.people ?? 0);

/** 校验成员表：最多 20 人，未知字段丢掉，id 缺失或重复就重新编号 */
export function validMembers(v: unknown): Member[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const seen = new Set<string>();
  return v.slice(0, 20).flatMap((raw, i): Member[] => {
    if (!raw || typeof raw !== "object") return [];
    const r = raw as Record<string, unknown>;
    if (!MEMBER_AGES.includes(r.age as MemberAge)) return [];
    let id = typeof r.id === "string" && /^[a-z0-9-]{1,24}$/i.test(r.id) ? r.id : `m${i + 1}`;
    while (seen.has(id)) id = `${id}x`;
    seen.add(id);
    const m: Member = { id, age: r.age as MemberAge };
    if (MOBILITY.includes(r.mobility as never)) m.mobility = r.mobility as Member["mobility"];
    if (r.helper === true && (m.age === "adult" || m.age === "senior")) m.helper = true;
    if (typeof r.roomId === "string" && r.roomId && r.roomId.length <= 80) m.roomId = r.roomId;
    return [m];
  });
}

type Template = { id: string; label: I18n; members: Omit<Member, "id">[]; cats?: number; dogs?: number };

export const HOUSEHOLD_TEMPLATES: Template[] = [
  { id: "single", label: I("Living alone", "独居", "獨居", "一人暮らし"), members: [{ age: "adult" }] },
  { id: "couple", label: I("Couple", "两口之家", "兩公婆", "夫婦・カップル"), members: [{ age: "adult" }, { age: "adult" }] },
  { id: "young-family", label: I("Young family", "有娃家庭", "有小朋友", "子育て世帯"), members: [{ age: "adult" }, { age: "adult" }, { age: "infant" }, { age: "child" }] },
  { id: "three-gen", label: I("Three generations", "三代同堂", "三代同堂", "三世代"), members: [{ age: "adult" }, { age: "adult" }, { age: "senior" }, { age: "senior" }, { age: "child" }] },
  { id: "three-gen-helper", label: I("Three generations + live-in helper", "三代同堂 + 住家阿姨", "三代同堂 + 姐姐", "三世代＋住み込みヘルパー"), members: [{ age: "adult" }, { age: "adult" }, { age: "senior" }, { age: "senior" }, { age: "child" }, { age: "adult", helper: true }] },
  { id: "seniors", label: I("Older couple", "长者夫妇", "長者夫婦", "シニア夫婦"), members: [{ age: "senior" }, { age: "senior" }] },
  { id: "pet-couple", label: I("Couple with a cat", "两人一猫", "兩人一貓", "二人と猫"), members: [{ age: "adult" }, { age: "adult" }], cats: 1 },
];

/** 套用模板：替换成员和宠物，生活习惯（宴客、地坐、礼拜……）保留 */
export function applyTemplate(h: Household | undefined, id: string): Household {
  const t = HOUSEHOLD_TEMPLATES.find((x) => x.id === id);
  if (!t) return { ...h };
  const members = t.members.map((m, i) => ({ ...m, id: `m${i + 1}` }));
  const out: Household = { ...h, members, people: members.length };
  if (t.cats) out.cats = t.cats;
  else delete out.cats;
  if (t.dogs) out.dogs = t.dogs;
  else delete out.dogs;
  return out;
}

const AGE_EN: Record<MemberAge, string> = { infant: "baby (0–2)", child: "child (3–12)", teen: "teenager", adult: "adult", senior: "older person (65+)" };

/** 给智能体的一句话：2 adults, 1 older person (65+) who uses a walker and sleeps in master … */
export function membersBrief(h?: Household): string {
  const parts = (h?.members ?? []).map((m) =>
    [m.helper ? "live-in helper" : AGE_EN[m.age], m.mobility ? `uses a ${m.mobility}` : "", m.roomId ? `sleeps in ${m.roomId}` : ""].filter(Boolean).join(", "),
  );
  if (h?.cats) parts.push(`${h.cats} cat${h.cats > 1 ? "s" : ""}`);
  if (h?.dogs) parts.push(`${h.dogs} dog${h.dogs > 1 ? "s" : ""}`);
  return parts.length ? `members: ${parts.join("; ")}` : "";
}

// ---------- 几何：通道宽度、回转空地 ----------

type Piece = { p: Placement; it: CatalogItem; r: Rect };
const NOT_OBSTACLE = new Set(["rug", "cushion"]);

function pieces(ps: Placement[], roomId?: string): Piece[] {
  return ps.flatMap((p) => {
    const it = findItem(p.itemId);
    if (!it || (roomId && p.roomId !== roomId)) return [];
    return [{ p, it, r: footprint(it, p.x, p.z, p.rot) }];
  });
}

/** 轴向射线从 o 出发，到房间墙或其他家具的距离 */
function rayClear(o: { x: number; z: number }, dir: { x: number; z: number }, room: Room, others: Rect[]): number {
  let best = Infinity;
  const poly = room.polygon;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const den = dir.x * ez - dir.z * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - o.x) * ez - (a.z - o.z) * ex) / den;
    const u = ((a.x - o.x) * dir.z - (a.z - o.z) * dir.x) / den;
    if (t > 1e-4 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, t);
  }
  for (const r of others) {
    if (dir.x !== 0 ? o.z > r.minZ && o.z < r.maxZ : o.x > r.minX && o.x < r.maxX) {
      const t = dir.x > 0 ? r.minX - o.x : dir.x < 0 ? o.x - r.maxX : dir.z > 0 ? r.minZ - o.z : o.z - r.maxZ;
      if (t > -1e-3) best = Math.min(best, Math.max(0, t));
    }
  }
  return best;
}

/** 家具某一侧（局部方向 lx, lz）的净空：沿这一侧取三条射线，取最宽的一条 */
function sideClear(pc: Piece, lx: number, lz: number, room: Room, others: Rect[]): number {
  const rad = (pc.p.rot * Math.PI) / 180;
  const dir = { x: Math.round(lx * Math.cos(rad) + lz * Math.sin(rad)), z: Math.round(-lx * Math.sin(rad) + lz * Math.cos(rad)) };
  const { r } = pc;
  const cx = (r.minX + r.maxX) / 2;
  const cz = (r.minZ + r.maxZ) / 2;
  const hx = (r.maxX - r.minX) / 2;
  const hz = (r.maxZ - r.minZ) / 2;
  return Math.max(
    ...[-0.3, 0, 0.3].map((f) => {
      const o = dir.x !== 0 ? { x: cx + dir.x * hx, z: cz + f * 2 * hz } : { x: cx + f * 2 * hx, z: cz + dir.z * hz };
      return rayClear(o, dir, room, others);
    }),
  );
}

// 坐沙发时前面的茶几、矮桌不算挡路（行动不便的人从侧面进出）
const SOFT_FRONT = new Set(["coffee_table", "floor_table"]);

/** 助行器 / 轮椅够不着的家具：床两侧都太窄、柜子和沙发前面太窄 */
export function tightSpots(room: Room, ps: Placement[], need: number): { it: CatalogItem; p: Placement; clear: number }[] {
  const list = pieces(ps, room.id).filter((x) => !NOT_OBSTACLE.has(x.it.shape) && x.it.shape !== "lamp");
  const out: { it: CatalogItem; p: Placement; clear: number }[] = [];
  for (const pc of list) {
    const others = (skip: Set<string>) => list.filter((o) => o !== pc && !skip.has(o.it.category)).map((o) => o.r);
    let clear: number;
    if (pc.it.shape === "bed" && !pc.it.infant) {
      const o = others(new Set(["nightstand"]));
      clear = Math.max(sideClear(pc, 1, 0, room, o), sideClear(pc, -1, 0, room, o));
    } else if (["wardrobe", "shelf", "cabinet"].includes(pc.it.shape) || pc.it.category === "shoe_cabinet") {
      clear = sideClear(pc, 0, 1, room, others(new Set()));
    } else if (pc.it.shape === "sofa" || pc.it.category === "armchair") {
      clear = sideClear(pc, 0, 1, room, others(SOFT_FRONT));
    } else continue;
    if (clear < need - 0.005) out.push({ it: pc.it, p: pc.p, clear: Math.round(clear * 100) / 100 });
  }
  return out.sort((a, b) => a.clear - b.clear);
}

const distToRect = (p: { x: number; z: number }, r: Rect) => Math.hypot(Math.max(r.minX - p.x, 0, p.x - r.maxX), Math.max(r.minZ - p.z, 0, p.z - r.maxZ));
function distToSeg(p: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }) {
  const ex = b.x - a.x;
  const ez = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(p.x - a.x - t * ex, p.z - a.z - t * ez);
}

/** 房间里有没有一块直径 d 的空地（轮椅回转 1.5 米） */
export function hasTurningCircle(room: Room, ps: Placement[], d = 1.5): boolean {
  const rects = pieces(ps, room.id).filter((x) => !NOT_OBSTACLE.has(x.it.shape)).map((x) => x.r);
  const xs = room.polygon.map((p) => p.x);
  const zs = room.polygon.map((p) => p.z);
  const rad = d / 2;
  for (let x = Math.min(...xs) + rad; x <= Math.max(...xs) - rad + 1e-6; x += 0.1) {
    for (let z = Math.min(...zs) + rad; z <= Math.max(...zs) - rad + 1e-6; z += 0.1) {
      const p = { x, z };
      if (!pointInPolygon(p, room.polygon)) continue;
      if (room.polygon.some((a, i) => distToSeg(p, a, room.polygon[(i + 1) % room.polygon.length]) < rad)) continue;
      if (rects.some((r) => distToRect(p, r) < rad)) continue;
      return true;
    }
  }
  return false;
}

// ---------- 规则 ----------

export type MembersCtx = { placements: Placement[]; household: Household; fp: Floorplan | null; units: Units; market?: string; shelterRoomId?: string };

/** 一张床能睡几个人（婴儿床不算） */
export const bedSleeps = (it: CatalogItem) => (it.infant ? 0 : it.sleeps ?? ((it.mattress?.[0] ?? it.w * 100 - 10) >= 135 ? 2 : 1));
const isBed = (it: CatalogItem) => it.shape === "bed";
const CAT_SCRATCH = /boucl|linen|velvet|rattan|paper cord|wicker|cane|cotton|wool|jute/i;
const SCRATCH_SAFE = /tech fabric|scratch-resistant/i;
const TALL_KINDS = new Set(["wardrobe", "shelf", "shoe_cabinet", "altar_cabinet"]);
const TIP_H = 0.686; // 27 英寸：美国 STURDY 标准的高度门槛，也用作一般防倾倒提醒
const round = (it: CatalogItem) => /round/i.test(it.name.en);
const HARD_TOP = /marble|sintered stone|glass|stone/i;

const names = (xs: { it: CatalogItem }[], lang: "en" | "zh-Hans" | "zh-Hant" | "ja", n = 3) => {
  const uniq = [...new Map(xs.map((x) => [x.it.id, x.it])).values()];
  const sep = lang === "en" ? ", " : "、";
  return uniq.slice(0, n).map((it) => it.name[lang]).join(sep) + (uniq.length > n ? (lang === "en" ? ` and ${uniq.length - n} more` : ` 等 ${uniq.length} 件`) : "");
};
const N = (xs: { it: CatalogItem }[]) => ({ en: names(xs, "en"), hans: names(xs, "zh-Hans"), hant: names(xs, "zh-Hant"), ja: names(xs, "ja") });

export function checkMembers(ctx: MembersCtx): ComplianceIssue[] {
  const h = ctx.household;
  const members = h.members ?? [];
  const all = pieces(ctx.placements);
  if (!all.length || (!members.length && !h.cats && !h.dogs)) return [];
  const { fp, units } = ctx;
  const len = (m: number) => fmtLen(m, units);
  const roomName = (id: string) => fp?.rooms.find((r) => r.id === id)?.name ?? I(id, id, id, id);
  const out: ComplianceIssue[] = [];
  const push = (level: ComplianceIssue["level"], at: { p: Placement } | undefined, message: I18n) => {
    const a = at ?? all[0];
    out.push({ uid: a.p.uid, itemId: a.p.itemId, level, kind: "household", message });
  };

  // 1. 床位：婴儿以外每人一个床位；分了房间的，按房间核对
  const sleepers = members.filter((m) => m.age !== "infant");
  const beds = all.filter(({ it }) => isBed(it) && !it.infant);
  const spots = beds.reduce((s, { it }) => s + bedSleeps(it), 0);
  if (sleepers.length && spots < sleepers.length) {
    push("warn", beds[0], I(
      `${sleepers.length} people (not counting babies) but the beds sleep ${spots}. Add a bed — a 0.9 m single bed, or a bunk bed for two children.`,
      `除婴儿外有 ${sleepers.length} 人，床只够睡 ${spots} 人。可以加一张 0.9 米单人床，两个孩子可以用上下铺。`,
      `除咗 BB 有 ${sleepers.length} 人，張床淨係夠 ${spots} 人瞓。可以加張 0.9 米單人床，兩個小朋友可以用碌架床。`,
      `乳児を除くと ${sleepers.length} 人ですが、ベッドは ${spots} 人分です。0.9m のシングルベッドか、子ども 2 人なら二段ベッドを追加しましょう。`,
    ));
  }
  for (const roomId of [...new Set(sleepers.map((m) => m.roomId).filter((x): x is string => !!x))]) {
    const need = sleepers.filter((m) => m.roomId === roomId).length;
    const here = beds.filter(({ p }) => p.roomId === roomId).reduce((s, { it }) => s + bedSleeps(it), 0);
    if (here < need && fp?.rooms.some((r) => r.id === roomId)) {
      const n = roomName(roomId);
      push("warn", beds.find(({ p }) => p.roomId === roomId), I(
        `${n.en}: ${need} ${need === 1 ? "person sleeps" : "people sleep"} here but the beds sleep ${here}.`,
        `${n["zh-Hans"]}：安排了 ${need} 人睡，床只够 ${here} 人。`,
        `${n["zh-Hant"]}：安排咗 ${need} 人瞓，床淨係夠 ${here} 人。`,
        `${n.ja}：${need} 人が寝る予定ですが、ベッドは ${here} 人分です。`,
      ));
    }
  }
  const infants = members.filter((m) => m.age === "infant").length;
  const cribs = all.filter(({ it }) => it.infant).length;
  if (infants > cribs) {
    push("info", undefined, I(
      `Baby: no crib yet. Put a crib beside the parents' bed — sharing the room but not the bed is the usual safety advice for babies.`,
      `婴儿：还没有婴儿床。建议在父母床边放一张婴儿床——同房不同床是常见的婴儿睡眠安全建议。`,
      `BB：仲未有嬰兒床。建議喺父母張床側邊放張嬰兒床——同房唔同床係常見嘅嬰兒睡眠安全建議。`,
      `赤ちゃん：ベビーベッドがまだありません。親のベッドの横に置きましょう（同室・別ベッドが一般的な安全上の推奨です）。`,
    ));
  }

  // 2. 长者和行动不便：坐高、床高、通道、回转空地
  const elders = members.filter((m) => m.age === "senior" || m.mobility);
  if (elders.length) {
    const living = all.filter(({ p, it }) => fp?.rooms.find((r) => r.id === p.roomId)?.kind === "living" && (it.category === "sofa" || it.category === "armchair"));
    const good = living.filter(({ it }) => (it.seatH ?? 0) >= 0.45 && it.arms);
    if (living.length && !good.length) {
      const low = [...living].sort((a, b) => (a.it.seatH ?? 0) - (b.it.seatH ?? 0))[0];
      const hh = low.it.seatH ? len(low.it.seatH) : "";
      push("warn", low, I(
        `Older members: the living-room seats are low (${low.it.name.en}${hh ? `, seat ${hh}` : ""}). A firm seat of ${len(0.45)} or more with arms is much easier to get up from — add a high-seat armchair or choose a high-seat sofa.`,
        `家有长者：客厅座位偏低（${low.it.name["zh-Hans"]}${hh ? `，坐高 ${hh}` : ""}）。坐高 ${len(0.45)} 以上、坐垫偏硬、带扶手，起身会省力很多。可以加一张高坐扶手椅，或换高坐沙发。`,
        `屋企有長者：客廳座位偏矮（${low.it.name["zh-Hant"]}${hh ? `，座高 ${hh}` : ""}）。座高 ${len(0.45)} 以上、坐墊偏硬、有扶手，起身會省力好多。可以加張高座扶手椅，或者換高座梳化。`,
        `高齢のご家族：リビングの座面が低めです（${low.it.name.ja}${hh ? `、座面 ${hh}` : ""}）。座面 ${len(0.45)} 以上で固め、肘掛け付きなら立ち上がりが楽です。ハイシートのアームチェアかソファを。`,
      ));
    }
    if (h.floorSeating) {
      push("info", living[0], I(
        "Floor seating with older members: keep at least one high chair with arms in the living room — getting up from the floor or a low floor sofa is hard on knees.",
        "习惯席地而坐、家里又有长者：客厅至少留一张带扶手的高椅子，从地上或矮地台沙发起身很伤膝盖。",
        "習慣坐地、屋企又有長者：客廳最少留一張有扶手嘅高櫈，由地下或者矮地台梳化起身好傷膝頭。",
        "床座の習慣と高齢のご家族：リビングに肘掛け付きの高い椅子を少なくとも 1 脚。床や低いソファからの立ち上がりは膝に負担です。",
      ));
    }
    // 床高：分了房间的看那间房的床；没分房间的，在其他房间里找一张合适的，都不合适就提示最高的那张
    const assigned = [...new Set(elders.map((m) => m.roomId).filter((x): x is string => !!x))];
    for (const key of [...assigned, ...(elders.some((m) => !m.roomId) ? ["*"] : [])]) {
      const theirs = beds.filter(({ p }) => (key === "*" ? !assigned.includes(p.roomId) : p.roomId === key)).filter(({ it }) => it.seatH);
      if (!theirs.length || theirs.some(({ it }) => (it.seatH ?? 0) >= 0.45)) continue;
      const b = [...theirs].sort((x, y) => (y.it.seatH ?? 0) - (x.it.seatH ?? 0))[0];
      const m = { roomId: key === "*" ? undefined : key };
      const where = m.roomId ? roomName(m.roomId) : null;
      push("warn", b, I(
        `${where ? `${where.en}: ` : ""}${b.it.name.en} sleeps at about ${len(b.it.seatH!)}. For an older person ${len(0.45)}–${len(0.55)} is easier to get in and out of — choose a raised bed, or ask the factory for higher legs.`,
        `${where ? `${where["zh-Hans"]}：` : ""}${b.it.name["zh-Hans"]}睡面高约 ${len(b.it.seatH!)}。长者上下床以 ${len(0.45)}–${len(0.55)} 为宜，可以换加高床，或请工厂加高床脚。`,
        `${where ? `${where["zh-Hant"]}：` : ""}${b.it.name["zh-Hant"]}瞓面高約 ${len(b.it.seatH!)}。長者上落床以 ${len(0.45)}–${len(0.55)} 為宜，可以換加高床，或者叫工廠加高床腳。`,
        `${where ? `${where.ja}：` : ""}${b.it.name.ja}の寝面は約 ${len(b.it.seatH!)} です。高齢の方には ${len(0.45)}〜${len(0.55)} が乗り降りしやすい高さです。ハイタイプのベッドか、脚を高くする特注を。`,
      ));
    }
    const rugs = all.filter(({ it }) => it.shape === "rug").length;
    push("info", undefined, I(
      `For older members: grab bars by the toilet and in the shower, non-slip bathroom floors, and night lights from the bedroom to the bathroom (add them in the electrical plan).${rugs ? ` ${rugs} rug${rugs > 1 ? "s" : ""} in the plan: use non-slip underlay and keep them off walking routes.` : ""}`,
      `家有长者：马桶旁和淋浴区装扶手，浴室地面防滑，卧室到浴室沿路装夜灯（可在电路设计里加）。${rugs ? `方案里有 ${rugs} 张地毯，要加防滑垫，别铺在常走的路线上。` : ""}`,
      `屋企有長者：廁所同淋浴位裝扶手，浴室地面防滑，由睡房到浴室沿路裝夜燈（可以喺電路設計加）。${rugs ? `方案有 ${rugs} 張地氈，要加防滑墊，唔好鋪喺成日行嘅路線。` : ""}`,
      `高齢のご家族：トイレ横とシャワーに手すり、浴室の床は滑り止め、寝室から浴室までの足元灯（電気設計で追加できます）。${rugs ? `ラグが ${rugs} 枚あります。滑り止めを敷き、よく通る動線には置かないでください。` : ""}`,
    ));
  }
  const mobile = members.filter((m) => m.mobility);
  if (mobile.length && fp) {
    const wheel = mobile.some((m) => m.mobility === "wheelchair");
    const need = 0.9;
    const aid = I(wheel ? "a wheelchair" : "a walker", wheel ? "轮椅" : "助行器", wheel ? "輪椅" : "助行架", wheel ? "車いす" : "歩行器");
    const rooms = [...new Set([...fp.rooms.filter((r) => r.kind === "living").map((r) => r.id), ...mobile.map((m) => m.roomId).filter((x): x is string => !!x)])]
      .map((id) => fp.rooms.find((r) => r.id === id))
      .filter((r): r is Room => !!r);
    for (const room of rooms) {
      const tight = tightSpots(room, ctx.placements, need).slice(0, 3);
      if (tight.length) {
        const list = (lang: "en" | "zh-Hans" | "zh-Hant" | "ja") => tight.map((x) => `${x.it.name[lang]} ${len(x.clear)}`).join(lang === "en" ? "; " : "；");
        push("warn", tight[0], I(
          `${room.name.en}: ${aid.en} needs about ${len(need)} of clear floor beside the bed and in front of seats and cupboards. Too narrow now: ${list("en")}.`,
          `${room.name["zh-Hans"]}：用${aid["zh-Hans"]}时，床边、座位前和柜门前要留约 ${len(need)} 通道。现在太窄的地方：${list("zh-Hans")}。`,
          `${room.name["zh-Hant"]}：用${aid["zh-Hant"]}嘅話，床邊、座位前同櫃門前要留大約 ${len(need)} 通道。而家太窄嘅位：${list("zh-Hant")}。`,
          `${room.name.ja}：${aid.ja}を使う場合、ベッド脇・座席前・収納前に約 ${len(need)} の通路が必要です。狭い箇所：${list("ja")}。`,
        ));
      }
      if (wheel && !hasTurningCircle(room, ctx.placements)) {
        const d = fmtRoomLen(1.5, units);
        push("warn", all.find(({ p }) => p.roomId === room.id), I(
          `${room.name.en}: no clear ${d} circle for turning a wheelchair. Move or drop a piece so there is one open spot.`,
          `${room.name["zh-Hans"]}：没有直径 ${d} 的空地给轮椅转身。挪开或去掉一件家具，留出一块空地。`,
          `${room.name["zh-Hant"]}：冇直徑 ${d} 嘅空位俾輪椅轉身。搬開或者減一件傢俬，留返一塊空位。`,
          `${room.name.ja}：車いすが回転できる直径 ${d} の空きがありません。家具を移すか減らして 1 か所空けてください。`,
        ));
      }
    }
    if (mobile.some((m) => !m.roomId)) {
      push("info", undefined, I(
        `Tell Kanshan which room the family member using ${aid.en} sleeps in, so the bedroom can be checked too (only the living room is checked now).`,
        `告诉看山师傅用${aid["zh-Hans"]}的家人睡哪间房，就能把卧室也一起检查（现在只检查了客厅）。`,
        `話俾看山師傅用${aid["zh-Hant"]}嘅家人瞓邊間房，就可以連睡房一齊檢查（而家淨係檢查咗客廳）。`,
        `${aid.ja}を使うご家族の寝室を指定すると、寝室も確認できます（現在はリビングのみ）。`,
      ));
    }
  }

  // 3. 婴幼儿和儿童：防倾倒、桌角、上下铺、学习桌
  const kids = members.filter((m) => m.age === "infant" || m.age === "child");
  if (kids.length) {
    const tall = all.filter(({ it }) => TALL_KINDS.has(it.category) && it.h >= TIP_H);
    if (tall.length) {
      const n = N(tall);
      push("warn", tall[0], I(
        `Children at home: ${tall.length} tall piece${tall.length > 1 ? "s" : ""} (${n.en}) can tip over if a child climbs or pulls drawers. Anchor every one to the wall and ask the factory to include anti-tip kits.`,
        `家有小孩：${tall.length} 件高柜（${n.hans}）孩子攀爬或拉抽屉时可能倾倒。每件都要固定在墙上，并请工厂随货附防倾倒配件。`,
        `屋企有小朋友：${tall.length} 件高櫃（${n.hant}）小朋友爬或者拉櫃桶時可能會冧。每件都要鎖喺牆，並叫工廠隨貨附防傾倒配件。`,
        `お子さんがいる家庭：背の高い家具 ${tall.length} 点（${n.ja}）は、よじ登りや引き出しで転倒するおそれがあります。すべて壁に固定し、転倒防止金具の同梱を工場に依頼してください。`,
      ));
    }
    const corners = all.filter(({ it }) => ["coffee_table", "dining_table", "tv_cabinet", "floor_table"].includes(it.category) && (!round(it) || HARD_TOP.test(it.material)));
    if (corners.length) {
      const n = N(corners);
      push("info", corners[0], I(
        `Toddler-height corners: ${n.en}. Ask the factory for rounded corners (radius 10 mm or more) or add corner guards; stone and glass tops need eased edges.`,
        `小孩高度的桌角：${n.hans}。请工厂把外露直角做成 10 毫米以上的圆角，或者加防撞角；石材、玻璃台面边缘要倒圆。`,
        `小朋友高度嘅枱角：${n.hant}。叫工廠將外露直角做成 10 毫米以上嘅圓角，或者加防撞角；石材、玻璃枱面邊要倒圓。`,
        `子どもの頭の高さの角：${n.ja}。工場に角を R10mm 以上の丸みにしてもらうか、コーナーガードを。石・ガラス天板は面取りを。`,
      ));
    }
    const bunk = all.find(({ it }) => it.category === "bunk_bed");
    if (bunk) {
      push("info", bunk, I(
        "Bunk bed: the top bunk is not for children under 6. Keep guard rails on all sides, and keep it away from windows and ceiling fans.",
        "上下铺：上铺不适合 6 岁以下的孩子。四周都要有护栏，并远离窗户和吊扇。",
        "碌架床：上格唔適合 6 歲以下小朋友。四邊都要有圍欄，並且遠離窗同吊扇。",
        "二段ベッド：上段は 6 歳未満には向きません。全周にガードを付け、窓や天井ファンから離して置きましょう。",
      ));
    }
  }
  const school = members.filter((m) => m.age === "child" || m.age === "teen").length;
  const desks = all.filter(({ it }) => it.category === "desk").length;
  if (school && desks < school) {
    push("info", undefined, I(
      `${school} school-age child${school > 1 ? "ren" : ""}, ${desks} desk${desks === 1 ? "" : "s"} in the plan. Add a desk per child — a height-adjustable one grows with them.`,
      `有 ${school} 个上学的孩子，方案里只有 ${desks} 张书桌。建议每个孩子一张，升降款可以跟着长高。`,
      `有 ${school} 個返學嘅小朋友，方案得 ${desks} 張書枱。建議每人一張，升降款可以跟住佢哋長高。`,
      `学齢の子ども ${school} 人に対し、デスクは ${desks} 台です。1 人 1 台を。高さ調節式なら成長に合わせられます。`,
    ));
  }

  // 4. 住家帮佣：要有自己的床和收纳；用防空房要守规矩
  for (const m of members.filter((x) => x.helper)) {
    const local = ctx.market === "SG" || ctx.market === "HK"
      ? I(
        ctx.market === "SG" ? " Singapore's Ministry of Manpower expects adequate shelter, ventilation and privacy — check the current rules." : " Hong Kong's Labour Department expects suitable accommodation with reasonable privacy — check the current rules.",
        ctx.market === "SG" ? "新加坡人力部要求给外佣提供有遮蔽、通风、有隐私的住处，请核实最新规定。" : "香港劳工处要求为外佣提供合适、有合理私隐的住宿，请核实最新规定。",
        ctx.market === "SG" ? "新加坡人力部要求俾外傭有遮蔽、通風、有私隱嘅住處，請核實最新規定。" : "香港勞工處要求為外傭提供合適、有合理私隱嘅住宿，請核實最新規定。",
        ctx.market === "SG" ? "シンガポール人材開発省は、住み込みヘルパーに雨風・換気・プライバシーを確保した住居を求めています（最新の規定を確認してください）。" : "香港労工処は、住み込みヘルパーに適切でプライバシーのある住居を求めています（最新の規定を確認してください）。",
      )
      : I("", "", "", "");
    if (!m.roomId) {
      push("info", undefined, I(
        `Live-in helper: choose the room they sleep in so Kanshan can check the bed and storage.${local.en}`,
        `住家阿姨：选好她睡哪间房，看山师傅就能核对床和收纳。${local["zh-Hans"]}`,
        `住家姐姐：揀好佢瞓邊間房，看山師傅就可以核對床同收納。${local["zh-Hant"]}`,
        `住み込みヘルパー：寝る部屋を指定すると、ベッドと収納を確認できます。${local.ja}`,
      ));
      continue;
    }
    const n = roomName(m.roomId);
    const storage = all.some(({ p, it }) => p.roomId === m.roomId && ["wardrobe", "cabinet", "shelf"].includes(it.shape));
    if (!storage) {
      push("info", all.find(({ p }) => p.roomId === m.roomId), I(
        `${n.en} (helper's room): add a wardrobe for personal belongings — a narrow 0.8 m one fits small rooms.${local.en}`,
        `${n["zh-Hans"]}（阿姨房）：加一个衣柜放个人物品，窄款 0.8 米适合小房间。${local["zh-Hans"]}`,
        `${n["zh-Hant"]}（姐姐房）：加個衣櫃放個人物品，窄身 0.8 米啱細房。${local["zh-Hant"]}`,
        `${n.ja}（ヘルパーの部屋）：私物用のワードローブを。0.8m のスリムタイプなら小部屋にも入ります。${local.ja}`,
      ));
    }
    if (m.roomId === ctx.shelterRoomId) {
      push("warn", all.find(({ p }) => p.roomId === m.roomId), I(
        `${n.en} is the household shelter: no drilling, so use free-standing furniture only and keep the steel door able to close. Shelters are small and usually have no window — check the local rules before using it as a bedroom.`,
        `${n["zh-Hans"]}是防空房：不能钻孔，只能放落地家具，钢门要能随时关上。防空房面积小、通常没有窗，拿来当卧室前请先核实当地规定。`,
        `${n["zh-Hant"]}係防空房：唔可以鑽窿，淨係可以擺落地傢俬，鋼門要隨時關得埋。防空房細、通常冇窗，用嚟做睡房之前請先核實當地規定。`,
        `${n.ja}はシェルター室です。穴あけ不可のため置き家具のみ、鋼製扉は常に閉められるように。狭く通常は窓もないため、寝室として使う前に現地の規定を確認してください。`,
      ));
    }
  }

  // 5. 猫狗：怕抓的面料、掉毛
  const upholstered = all.filter(({ it }) => ["sofa", "armchair", "dining_chair", "bed", "rug"].includes(it.category) && CAT_SCRATCH.test(it.material) && !SCRATCH_SAFE.test(it.material));
  if (h.cats && upholstered.length) {
    const n = N(upholstered);
    push("warn", upholstered[0], I(
      `Cats: ${n.en} — claws catch on bouclé, linen, velvet, rattan and paper cord. Choose scratch-resistant tech fabric or removable covers. Also leave about ${len(0.6)} × ${len(0.5)} for a litter box in the service yard or a bathroom corner.`,
      `养猫：${n.hans}——圈绒、亚麻、丝绒、藤编、纸绳容易被猫抓坏。建议选防猫抓科技布或可拆洗套。另外在工作阳台或浴室角落留约 ${len(0.6)} × ${len(0.5)} 放猫砂盆。`,
      `養貓：${n.hant}——圈絨、亞麻、絲絨、藤編、紙繩好易俾貓抓爛。建議揀防貓抓科技布或者可拆洗套。另外喺工作露台或者浴室角留大約 ${len(0.6)} × ${len(0.5)} 放貓砂盆。`,
      `猫：${n.ja}——ブークレ・リネン・ベルベット・ラタン・ペーパーコードは爪が引っかかります。防キズのテックファブリックかカバーリングを。トイレ用に約 ${len(0.6)} × ${len(0.5)} を家事スペースか浴室の隅に。`,
    ));
  } else if (h.dogs && upholstered.length) {
    const n = N(upholstered);
    push("info", upholstered[0], I(
      `Dogs: ${n.en} hold hair and wear quickly. Removable, washable covers or tech fabric are easier to keep clean; choose low-pile rugs.`,
      `养狗：${n.hans}容易粘毛、磨损。建议用可拆洗的套或科技布，地毯选短毛的。`,
      `養狗：${n.hant}好易黐毛、磨損。建議用可拆洗嘅套或者科技布，地氈揀短毛。`,
      `犬：${n.ja}は毛が付きやすく傷みやすい素材です。洗えるカバーかテックファブリック、ラグは短毛を。`,
    ));
  }
  return out;
}

/** 给工厂的要求（简体中文）：按家庭成员加 */
export function memberRequirements(items: CatalogItem[], h?: Household): string[] {
  const members = h?.members ?? [];
  const out: string[] = [];
  const kids = members.some((m) => m.age === "infant" || m.age === "child");
  if (kids) {
    for (const it of items.filter((x) => TALL_KINDS.has(x.category) && x.h >= TIP_H)) out.push(`「${it.id}」：买家家里有小孩，请随货附防倾倒固定件（墙面连接件 + 安装说明），抽屉加防拉出限位。`);
    for (const it of items.filter((x) => ["coffee_table", "dining_table", "tv_cabinet", "floor_table"].includes(x.category) && (!round(x) || HARD_TOP.test(x.material))))
      out.push(`「${it.id}」：买家家里有小孩，外露直角请做 R≥10mm 圆角，石材 / 玻璃台面边缘倒圆，并说明是否加价。`);
    for (const it of items.filter((x) => x.infant || x.category === "bunk_bed")) out.push(`「${it.id}」：儿童睡具，请使用水性漆或低 VOC 涂料，提供涂层重金属检测报告，护栏间距和高度请注明。`);
  }
  if (members.some((m) => m.age === "senior" || m.mobility)) {
    for (const it of items.filter((x) => x.shape === "bed" && !x.infant && (x.seatH ?? 1) < 0.45)) out.push(`床「${it.id}」：买家家里有长者，请报价加高床脚，使铺好床垫后睡面高度在 45–55cm。`);
  }
  if (h?.cats) {
    for (const it of items.filter((x) => ["sofa", "armchair", "dining_chair"].includes(x.category) && CAT_SCRATCH.test(x.material) && !SCRATCH_SAFE.test(x.material)))
      out.push(`「${it.id}」：买家养猫，请提供防猫抓科技布面料选项和小样，并报价差。`);
  }
  return out;
}
