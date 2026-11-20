// 家庭画像：家庭成员（见 members.ts）、多常在家请客、是否席地而坐、需不需要礼拜空地或神台、鞋子多少、做饭油烟重不重。
// 只记生活习惯，不记民族或宗教身份；规则按习惯判断，不按身份推测。
// 规则是确定性的（不靠模型），返回 ComplianceIssue（kind = household），和其他下单前检查一起显示。
import { findItem } from "./catalog";
import { PRESETS } from "./presets";
import { fmtArea, fmtRoomLen } from "./units";
import { checkMembers, membersBrief, peopleOf, seatedOf, validMembers } from "./members";
import type { ComplianceIssue, Floorplan, Household, I18n, ImportedFloorplan, Placement, Room, Units } from "./types";

export type HouseholdCtx = {
  placements: Placement[];
  household?: Household;
  floorplanId?: string;
  importedFloorplan?: ImportedFloorplan;
  awaitingFloorplan?: true;
  units: Units;
  market?: string;
  electric?: { shelterRoomId?: string };
  north?: number;
};

const int = (v: unknown, min: number, max: number) => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : undefined;
};
const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);

/** 校验界面或智能体传来的画像；只保留认识的字段，合并到原来的画像上 */
export function mergeHousehold(base: Household | undefined, input: Record<string, unknown>): Household {
  const out: Household = { ...base };
  const set = <K extends keyof Household>(k: K, v: Household[K] | undefined) => {
    if (input[k] === null) delete out[k];
    else if (v !== undefined) out[k] = v;
  };
  set("people", int(input.people, 1, 20));
  set("cats", int(input.cats, 0, 10));
  set("dogs", int(input.dogs, 0, 10));
  if (input.members !== undefined) {
    const members = input.members === null ? [] : validMembers(input.members);
    if (members) {
      // 有成员表时，常住人数跟着成员数走
      if (members.length) {
        out.members = members;
        out.people = members.length;
      } else delete out.members;
    }
  }
  set("guests", int(input.guests, 0, 40));
  set("shoes", int(input.shoes, 0, 300));
  set("floorSeating", bool(input.floorSeating));
  set("prayerSpace", bool(input.prayerSpace));
  set("altar", bool(input.altar));
  set("heavyCooking", bool(input.heavyCooking));
  return out;
}

export const hasHousehold = (h?: Household) => !!h && Object.values(h).some((v) => v !== undefined && v !== false && v !== 0 && !(Array.isArray(v) && !v.length));

/** 给智能体的一句话画像 */
export function householdBrief(h?: Household): string {
  if (!hasHousehold(h)) return "not set";
  const parts = [
    peopleOf(h) ? `${peopleOf(h)} people live here` : "",
    membersBrief(h),
    h!.guests ? `hosts up to ${h!.guests} at the table` : "",
    h!.floorSeating ? "often sits on the floor (floor cushions, low table, large rug)" : "",
    h!.prayerSpace ? "needs a clear prayer area kept free of furniture" : "",
    h!.altar ? "wants an altar / prayer cabinet" : "",
    h!.shoes ? `about ${h!.shoes} pairs of shoes` : "",
    h!.heavyCooking ? "cooks with heavy oil and smoke (stir-fry, deep-fry, curries)" : "",
  ].filter(Boolean);
  return parts.join("; ");
}

// ---------- 规则 ----------

const I = (en: string, hans: string, hant: string, ja: string): I18n => ({ en, "zh-Hans": hans, "zh-Hant": hant, ja });
const items = (ps: Placement[]) => ps.flatMap((p) => {
  const it = findItem(p.itemId);
  return it ? [{ p, it }] : [];
});
const MOVABLE = new Set(["rug", "cushion"]);

/** 房间里没被家具占的面积（地毯、坐垫不算占地） */
export function freeArea(room: Room, ps: Placement[]): number {
  const used = items(ps).filter(({ p, it }) => p.roomId === room.id && !MOVABLE.has(it.shape)).reduce((s, { it }) => s + it.w * it.d, 0);
  return Math.max(0, Math.round((room.area - used) * 10) / 10);
}

const SOFT = /linen|cotton|boucle|bouclé|velvet|fabric|wool/i;
const LIVING = (r: Room) => r.kind === "living";

export function checkHousehold(ctx: HouseholdCtx): ComplianceIssue[] {
  const h = ctx.household;
  if (!hasHousehold(h) || !ctx.placements.length) return [];
  const all = items(ctx.placements);
  // 不经过 floorplan.ts（它读文件，界面也会打包这个模块）：导入的户型或内置示意户型；早期如视扫描方案没有房间信息就跳过按房间的检查
  const fp: Floorplan | null = ctx.awaitingFloorplan ? null : ctx.importedFloorplan ?? PRESETS.find((p) => p.id === ctx.floorplanId) ?? null;
  const out: ComplianceIssue[] = [];
  const anchor = (pick?: { p: Placement }) => pick ?? all[0];
  const push = (level: ComplianceIssue["level"], at: { p: Placement } | undefined, message: I18n) => {
    const a = anchor(at as { p: Placement });
    if (a) out.push({ uid: a.p.uid, itemId: a.p.itemId, level, kind: "household", message });
  };
  const people = seatedOf(h); // 餐桌、沙发座位：婴儿不算
  const guests = h!.guests ?? 0;

  // 1. 餐桌够不够坐：常住人数看平时的座位，宴客人数看可延伸后的座位
  const tables = all.filter(({ it }) => it.category === "dining_table");
  const chairs = all.filter(({ it }) => it.category === "dining_chair").length;
  const seatsDaily = tables.reduce((s, { it }) => s + (it.seats ?? 4), 0);
  const seatsMax = tables.reduce((s, { it }) => s + (it.seatsMax ?? it.seats ?? 4), 0);
  if (people && !tables.length) {
    push("warn", undefined, I(
      `No dining table yet for ${people} people. Search dining_table with min_seats ${people}.`,
      `${people} 口人还没有餐桌。可以找能坐 ${people} 人以上的餐桌。`,
      `${people} 口人仲未有餐枱。可以搵坐到 ${people} 人以上嘅餐枱。`,
      `${people} 人分のダイニングテーブルがまだありません。${people} 人以上座れるテーブルを探しましょう。`,
    ));
  } else if (people && seatsDaily < people) {
    push("warn", tables[0], I(
      `The dining table seats ${seatsDaily}, but ${people} people live here. Choose a larger table (e.g. the 8-seat table) or an extendable one.`,
      `餐桌只能坐 ${seatsDaily} 人，家里常住 ${people} 人。建议换大餐桌（比如 8 人位）或可延伸餐桌。`,
      `餐枱淨係坐到 ${seatsDaily} 人，屋企住 ${people} 人。建議換大餐枱（例如 8 人位）或者伸縮餐枱。`,
      `テーブルは ${seatsDaily} 人掛けですが、${people} 人暮らしです。8 人掛けや伸長式のテーブルを検討してください。`,
    ));
  }
  if (guests && tables.length && seatsMax < guests) {
    push("info", tables[0], I(
      `You host up to ${guests} at the table; this table seats at most ${seatsMax}. An extendable table or a second folding table would cover gatherings.`,
      `宴客时最多 ${guests} 人同桌，这张餐桌最多坐 ${seatsMax} 人。可以换可延伸餐桌，或者备一张折叠桌。`,
      `請客最多 ${guests} 人同枱，呢張餐枱最多坐 ${seatsMax} 人。可以換伸縮餐枱，或者預多張摺枱。`,
      `来客時は最大 ${guests} 人ですが、このテーブルは最大 ${seatsMax} 人です。伸長式テーブルか折りたたみテーブルの追加を。`,
    ));
  }
  if (people && tables.length && chairs < Math.min(people, seatsDaily) && !h!.floorSeating) {
    push("info", tables[0], I(
      `${chairs} dining chairs for ${people} people — add ${Math.min(people, seatsDaily) - chairs} more.`,
      `餐椅只有 ${chairs} 把，常住 ${people} 人，还差 ${Math.min(people, seatsDaily) - chairs} 把。`,
      `餐椅得 ${chairs} 張，屋企 ${people} 人，仲差 ${Math.min(people, seatsDaily) - chairs} 張。`,
      `${people} 人に対してダイニングチェアが ${chairs} 脚です。あと ${Math.min(people, seatsDaily) - chairs} 脚必要です。`,
    ));
  }

  // 2. 客厅座位：沙发 + 扶手椅 + 地坐坐垫
  const living = all.filter(({ p }) => fp?.rooms.find((r) => r.id === p.roomId)?.kind === "living");
  const sofaSeats = living.reduce((s, { it }) => s + (it.category === "sofa" ? it.seats ?? 3 : it.category === "armchair" || it.shape === "cushion" ? 1 : 0), 0);
  const sofa = living.find(({ it }) => it.category === "sofa");
  if (people && sofaSeats < people) {
    push("warn", sofa, I(
      `Living-room seating for ${sofaSeats}, but ${people} people live here. Try a 4-seat or L/U-shaped sofa, or add floor cushions.`,
      `客厅只有 ${sofaSeats} 个座位，家里 ${people} 人。可以换四人位、L 形或 U 形沙发，或者加地坐坐垫。`,
      `客廳得 ${sofaSeats} 個位，屋企 ${people} 人。可以換四人位、L 形或者 U 形梳化，或者加地墊。`,
      `リビングの座席は ${sofaSeats} 人分で、${people} 人暮らしです。4 人掛けや L 字・U 字ソファ、床座用クッションの追加を。`,
    ));
  }

  // 3. 地坐：要大地毯、矮桌，还要留出空地
  if (h!.floorSeating) {
    const hasRug = living.some(({ it }) => it.shape === "rug");
    const hasLow = living.some(({ it }) => it.category === "floor_table" || it.shape === "cushion");
    if (!hasRug || !hasLow) {
      const rug = `${fmtRoomLen(3, ctx.units)} × ${fmtRoomLen(4, ctx.units)}`;
      push("info", sofa, I(
        `Floor seating: add ${[!hasRug ? `a large rug (${rug})` : "", !hasLow ? "a low table and floor cushions" : ""].filter(Boolean).join(" and ")} in the living room.`,
        `习惯地坐：客厅还缺${[!hasRug ? `大地毯（${rug}）` : "", !hasLow ? "矮桌和地坐坐垫" : ""].filter(Boolean).join("、")}。`,
        `習慣坐地：客廳仲欠${[!hasRug ? `大地氈（${rug}）` : "", !hasLow ? "矮枱同地墊" : ""].filter(Boolean).join("、")}。`,
        `床座の習慣：リビングに${[!hasRug ? `大きなラグ（${rug}）` : "", !hasLow ? "ローテーブルと床座クッション" : ""].filter(Boolean).join("・")}を加えましょう。`,
      ));
    }
    const room = fp?.rooms.find(LIVING);
    const need = 3 + 0.6 * Math.max(people, guests, 2);
    if (room && freeArea(room, ctx.placements) < need) {
      const free = fmtArea(freeArea(room, ctx.placements), ctx.units);
      const want = fmtArea(need, ctx.units);
      push("warn", sofa, I(
        `Only about ${free} of open floor left in the living room; sitting on the floor needs about ${want}. Use a smaller sofa or drop the coffee table.`,
        `客厅空地只剩约 ${free}，席地而坐需要约 ${want}。可以换小一号的沙发，或者不放茶几。`,
        `客廳淨返大約 ${free} 空位，坐地要大約 ${want}。可以換細啲嘅梳化，或者唔放茶几。`,
        `リビングの空きは約 ${free} です。床座には約 ${want} 必要です。ソファを小さくするかコーヒーテーブルを外しましょう。`,
      ));
    }
  }

  // 4. 礼拜空地：卧室或客厅里要有一块不放家具的空地（每人约 0.8×1.2 米，再加走道）
  if (h!.prayerSpace && fp) {
    const per = 0.96;
    const need = Math.round((per * Math.min(Math.max(people, 1), 4) + 1.5) * 10) / 10;
    const best = fp.rooms.filter((r) => r.kind === "living" || r.kind === "bedroom" || r.kind === "other").map((r) => ({ r, free: freeArea(r, ctx.placements) })).sort((a, b) => b.free - a.free)[0];
    if (!best || best.free < need) {
      push("warn", undefined, I(
        `No room keeps a clear prayer area of about ${fmtArea(need, ctx.units)}. Leave one bedroom corner or part of the living room free of furniture.`,
        `没有一间房留出约 ${fmtArea(need, ctx.units)} 的礼拜空地。建议在一间卧室或客厅留一块不放家具的地方。`,
        `冇一間房留到大約 ${fmtArea(need, ctx.units)} 嘅祈禱空位。建議喺一間睡房或者客廳留一塊唔放傢俬嘅地方。`,
        `約 ${fmtArea(need, ctx.units)} の礼拝スペースを確保できる部屋がありません。寝室の一角かリビングの一部を空けておきましょう。`,
      ));
    } else {
      const name = best.r.name;
      // 设了指北针就让用户照着图上的北找方向；没设就提醒户型图没有方位
      const set = ctx.north !== undefined;
      const dir = I(
        set ? "Use the north arrow on the floor plan to work out the direction, then confirm on site with a phone compass" : "The floor plan has no compass bearing yet (set the north arrow on the floor plan), so check the direction with a phone compass before fixing the layout",
        set ? "可以按户型图上的指北针判断朝向，到现场再用手机指南针确认" : "户型图还没有方位（可以在户型图上设置指北针），定位置前用手机指南针确认朝向",
        set ? "可以按戶型圖上嘅指北針判斷方向，到現場再用手機指南針確認" : "戶型圖仲未有方位（可以喺戶型圖設定指北針），定位前用手機指南針確認方向",
        set ? "間取り図の方位記号で向きを確かめ、現地でスマホのコンパスで確認してください" : "間取り図にまだ方位がないため（間取り図で方位記号を設定できます）、スマホのコンパスで向きを確認し",
      );
      push("info", undefined, I(
        `Prayer area: ${name.en} keeps about ${fmtArea(best.free, ctx.units)} clear. ${dir.en}, and keep a low cabinet nearby for mats and garments.`,
        `礼拜空地：${name["zh-Hans"]}还有约 ${fmtArea(best.free, ctx.units)} 空地。${dir["zh-Hans"]}；旁边可以放一个矮柜收礼拜毯和衣物。`,
        `祈禱空位：${name["zh-Hant"]}仲有大約 ${fmtArea(best.free, ctx.units)} 空位。${dir["zh-Hant"]}；側邊可以放個矮櫃收拜墊同衣物。`,
        `礼拝スペース：${name.ja}に約 ${fmtArea(best.free, ctx.units)} の空きがあります。${dir.ja}${set ? "。" : "、"}近くにマットや衣類用の低い収納を置きましょう。`,
      ));
    }
  }

  // 5. 神台 / 佛龛 / 祈祷柜
  if (h!.altar && !all.some(({ it }) => it.category === "altar_cabinet")) {
    push("info", undefined, I(
      "You want an altar / prayer cabinet — none in the plan yet. Search the altar_cabinet category; a wall-standing cabinet avoids drilling.",
      "需要神台 / 佛龛 / 祈祷柜，方案里还没有。可以在「祈祷柜」类里选；落地款不用在墙上钻孔。",
      "需要神枱 / 佛龕 / 祈禱櫃，方案仲未有。可以喺「祈禱櫃」類揀；落地款唔使喺牆鑽窿。",
      "祭壇・仏壇・祈りのキャビネットがまだプランにありません。床置きタイプなら壁に穴を開けずに済みます。",
    ));
  }

  // 6. 鞋柜容量：没填鞋子数就按每人 8 双估
  const shoes = h!.shoes ?? (peopleOf(h) ? peopleOf(h) * 8 : 0);
  if (shoes) {
    const cabinets = all.filter(({ it }) => it.category === "shoe_cabinet");
    const cap = cabinets.reduce((s, { it }) => s + (it.pairs ?? 0), 0);
    const est = h!.shoes === undefined;
    if (cap < shoes) {
      push("warn", cabinets[0], I(
        `Shoe storage for ${cap} pairs, but the family has about ${shoes}${est ? " (estimated at 8 per person)" : ""}. Add a tall shoe cabinet near the entrance.`,
        `鞋柜只放得下 ${cap} 双，全家约 ${shoes} 双${est ? "（按每人 8 双估算）" : ""}。建议在门口加一个高鞋柜。`,
        `鞋櫃淨係擺到 ${cap} 對，全家大約 ${shoes} 對${est ? "（按每人 8 對估）" : ""}。建議喺門口加個高鞋櫃。`,
        `靴の収納は ${cap} 足分ですが、家族で約 ${shoes} 足あります${est ? "（1 人 8 足で概算）" : ""}。玄関近くに背の高いシューズボックスを。`,
      ));
    }
  }

  // 7. 油烟重：建议大吸力油烟机；靠近厨房的布艺家具换成易清洁面料
  if (h!.heavyCooking) {
    const air = ctx.units === "imperial" ? "about 700 CFM" : "about 20 m³/min";
    const airZh = ctx.units === "imperial" ? "约 700 CFM" : "约 20 m³/分钟";
    const n = (k: number) => `${k} fabric piece${k === 1 ? "" : "s"}`;
    const soft = living.filter(({ it }) => (it.category === "sofa" || it.category === "dining_chair" || it.category === "armchair") && SOFT.test(it.material) && !/tech fabric|leather/i.test(it.material));
    push("info", soft[0], I(
      `Heavy cooking: choose a high-suction cooker hood (${air} or more) and keep the kitchen door or a glass partition.${soft.length ? ` ${n(soft.length)} in the living / dining area absorb oil smell — consider leather, tech fabric or removable covers.` : ""}`,
      `油烟重：建议选大吸力油烟机（${airZh}以上），厨房保留门或加玻璃隔断。${soft.length ? `客饭厅有 ${soft.length} 件布艺家具容易吸油烟味，可以换成真皮、科技布或可拆洗款。` : ""}`,
      `油煙大：建議揀大吸力抽油煙機（${airZh}以上），廚房保留門或者加玻璃間隔。${soft.length ? `客飯廳有 ${soft.length} 件布藝傢俬容易吸油煙味，可以換真皮、科技布或者可拆洗款。` : ""}`,
      `油煙が多い調理：吸込量の大きいレンジフード（${ctx.units === "imperial" ? "約 700 CFM" : "約 20 m³/分"} 以上）を選び、キッチンの扉かガラス間仕切りを残しましょう。${soft.length ? `LD の布張り家具 ${soft.length} 点は油の匂いを吸いやすいので、革・テックファブリック・カバーリングを検討してください。` : ""}`,
    ));
  }
  out.push(...checkMembers({ placements: ctx.placements, household: h!, fp, units: ctx.units, market: ctx.market, shelterRoomId: ctx.electric?.shelterRoomId }));
  return out;
}
