// 落单前检查的规则库（确定性规则，不靠模型）：床垫尺寸标准、气候、天然纤维检疫、易碎件、当地房屋限制。
// 电器合规和送货入屋在 budget.ts。每条规则独立，返回 ComplianceIssue；规则内容是示意，正式使用前须按当地规定核实。
import { findItem } from "./catalog";
import { findEstateFloorplan } from "./estateLibrary";
import { findMarket, isDomesticMarket } from "./markets";
import { checkHousehold } from "./household";
import {
  computeStairGeometry,
  filterCabinetsForLevel,
  filterPlacementsForLevel,
  resolveLevelFloorplan,
  type LevelsSettings,
} from "./levels";
import { memberRequirements } from "./members";
import { resolveMepStandard } from "./mep/standards";
import { PRESETS } from "./presets";
import { analyzeFloorplanUsage } from "./spatial";
import { fmtCm, unitsOf } from "./units";
import type { CabinetSettings } from "./cabinet/types";
import type { CatalogItem, ClimateZone, ComplianceIssue, ElectricSettings, Floorplan, Household, ImportedFloorplan, Market, Placement, RenovationStatus, Room, Units } from "./types";

type Ctx = { placements: Placement[]; market: string; floorplanId?: string; importedFloorplan?: ImportedFloorplan; awaitingFloorplan?: true; units?: Units; household?: Household; electric?: Partial<ElectricSettings>; north?: number; cabinets?: CabinetSettings; levels?: LevelsSettings; renovationStatus?: RenovationStatus; climateZone?: ClimateZone };

const WOOD = /oak|walnut|pine|beech|ash|wood|bamboo|teak|acacia/i;
const FIBER = /rattan|bamboo|jute|paper cord|wicker|cane|seagrass/i;
const FRAGILE = /marble|sintered stone|glass|ceramic/i;

const unique = (ctx: Ctx) => {
  const seen = new Set<string>();
  return ctx.placements.flatMap((p) => {
    const it = findItem(p.itemId);
    if (!it || seen.has(it.id)) return [];
    seen.add(it.id);
    return [{ p, it }];
  });
};

/** 当地最接近的床垫尺寸 */
export function nearestBed(m: Market, w: number) {
  return [...m.beds].sort((a, b) => Math.abs(a.w - w) - Math.abs(b.w - w))[0];
}

/** 床架是否按当地床垫尺寸做：宽、长都在 ±2cm 内才算合 */
export function bedFits(m: Market, mattress: [number, number]) {
  return m.beds.some((b) => Math.abs(b.w - mattress[0]) <= 2 && Math.abs(b.l - mattress[1]) <= 2);
}

function bedSize(ctx: Ctx, m: Market): ComplianceIssue[] {
  return unique(ctx).flatMap(({ p, it }) => {
    if (!it.mattress || bedFits(m, it.mattress)) return [];
    const [w, l] = it.mattress;
    const b = nearestBed(m, w);
    const u = unitsOf(ctx);
    const china = fmtCm([w, l], u);
    const local = `${b.name} ${fmtCm([b.w, b.l], u)}`;
    return [{
      uid: p.uid, itemId: it.id, level: "warn" as const, kind: "size" as const,
      message: {
        en: `${it.name.en}: the frame is built for a Chinese ${china} mattress, but ${m.name.en} mattresses and bedding are sized differently (nearest: ${local}). Ask the factory to build the frame for a local ${local} mattress, or order the mattress from the same factory.`,
        "zh-Hans": `${it.name["zh-Hans"]}：床架按国内 ${china} 床垫做，${m.name["zh-Hans"]}常见床垫和床品尺寸不同（最接近的是 ${local}），在当地买的床垫会放不进或留空。请工厂按当地 ${local} 床垫定做内框，或者连床垫一起向工厂订。`,
        "zh-Hant": `${it.name["zh-Hant"]}：床架按內地 ${china} 床褥做，${m.name["zh-Hant"]}常見床褥同床品尺寸唔同（最接近係 ${local}），喺當地買嘅床褥會放唔入或者有罅。請工廠按當地 ${local} 床褥度身做內框，或者連床褥一齊向工廠訂。`,
        ja: `${it.name.ja}：フレームは中国の ${china} マットレス用です。${m.name.ja}のマットレス・寝具とはサイズが異なります（最も近いのは ${local}）。現地の ${local} マットレスに合わせた内寸で製作するか、同じ工場でマットレスも注文してください。`,
      },
    }];
  });
}

function climate(ctx: Ctx, m: Market): ComplianceIssue[] {
  if (!m.humid) return [];
  const woods = unique(ctx).filter(({ it }) => WOOD.test(it.material) || /leather|rattan/i.test(it.material));
  if (!woods.length) return [];
  const { p, it } = woods[0];
  const n = woods.length;
  return [{
    uid: p.uid, itemId: it.id, level: "info", kind: "climate",
    message: {
      en: `${n} solid-wood / leather / rattan pieces going to a hot, humid climate. Ask for 10–12% wood moisture content and a sealed finish; keep the air-conditioning or a dehumidifier running in the first months to prevent cracking and mould.`,
      "zh-Hans": `有 ${n} 件实木 / 真皮 / 藤编家具要运到全年湿热的${m.name["zh-Hans"]}。要求工厂把木材含水率控制在 10%–12%、做封闭漆；到货头几个月开空调或除湿机，防开裂、防发霉。`,
      "zh-Hant": `有 ${n} 件實木 / 真皮 / 藤編傢俬要運去全年濕熱嘅${m.name["zh-Hant"]}。要工廠將木材含水率控制喺 10%–12%、做封閉漆；到貨頭幾個月開冷氣或者抽濕機，防爆裂、防發霉。`,
      ja: `無垢材・革・ラタンの家具 ${n} 点を高温多湿の${m.name.ja}へ送ります。含水率 10〜12% と目止め塗装を工場に指定し、到着後数か月はエアコンや除湿機で割れ・カビを防いでください。`,
    },
  }];
}

function fiber(ctx: Ctx, m: Market): ComplianceIssue[] {
  if (isDomesticMarket(m.code)) return [];
  return unique(ctx).flatMap(({ p, it }) => {
    if (!FIBER.test(it.material)) return [];
    const strict = m.code === "AU";
    return [{
      uid: p.uid, itemId: it.id, level: strict ? "warn" as const : "info" as const, kind: "quarantine" as const,
      message: strict
        ? {
            en: `${it.name.en}: rattan, bamboo and other plant fibres face strict biosecurity checks in Australia. Ask the factory for a fumigation / heat-treatment certificate; the container may be inspected, adding cost and delay.`,
            "zh-Hans": `${it.name["zh-Hans"]}：藤、竹、草编等植物纤维在澳洲检疫很严。请工厂提供熏蒸 / 热处理证明；货柜可能被开箱查验，产生额外费用和延误。`,
            "zh-Hant": `${it.name["zh-Hant"]}：藤、竹、草編等植物纖維喺澳洲檢疫好嚴。請工廠提供熏蒸 / 熱處理證明；貨櫃可能被開箱查驗，有額外費用同延誤。`,
            ja: `${it.name.ja}：ラタン・竹など植物繊維は豪州の検疫が厳格です。燻蒸／熱処理証明書を工場に依頼してください。開梱検査で費用と遅延が発生する場合があります。`,
          }
        : {
            en: `${it.name.en}: natural fibre — ask for mould and insect treatment and keep the treatment certificate with the shipping documents.`,
            "zh-Hans": `${it.name["zh-Hans"]}：天然纤维材质，要求工厂做防霉防虫处理，处理证明和船务文件放在一起。`,
            "zh-Hant": `${it.name["zh-Hant"]}：天然纖維材質，要工廠做防霉防蟲處理，處理證明同船務文件放埋一齊。`,
            ja: `${it.name.ja}：天然繊維。防カビ・防虫処理を依頼し、処理証明を船積書類と一緒に保管してください。`,
          },
    }];
  });
}

function fragile(ctx: Ctx, m: Market): ComplianceIssue[] {
  if (isDomesticMarket(m.code)) {
    return unique(ctx).flatMap(({ p, it }) => {
      if (!FRAGILE.test(it.material)) return [];
      return [{
        uid: p.uid, itemId: it.id, level: "info" as const, kind: "fragile" as const,
        message: {
          en: `${it.name.en}: stone / glass parts need protective wooden framing and corner guards for domestic transit; inspect corners upon in-home delivery before signing.`,
          "zh-Hans": `${it.name["zh-Hans"]}：石材 / 玻璃件国内专线运输建议加打防撞木框与加厚护角，发货前留存打包照，送货入户签收前当场开箱查验边角。`,
          "zh-Hant": `${it.name["zh-Hant"]}：石材 / 玻璃件國內專線運輸建議加打防撞木框與加厚護角，送貨入戶簽收前當場開箱驗貨。`,
          ja: `${it.name.ja}：石材・ガラス部材は中国国内輸送時の木枠・コーナー保護を指定し、搬入受取時に開梱検品してください。`,
        },
      }];
    });
  }
  return unique(ctx).flatMap(({ p, it }) => {
    if (!FRAGILE.test(it.material)) return [];
    return [{
      uid: p.uid, itemId: it.id, level: "info" as const, kind: "fragile" as const,
      message: {
        en: `${it.name.en}: stone / glass parts break easily in transit. Require a wooden crate (ISPM-15 marked), photos of the packed crate before loading, and cargo insurance.`,
        "zh-Hans": `${it.name["zh-Hans"]}：石材 / 玻璃件运输中容易碎。要求打木架（带 ISPM-15 标识）、装柜前拍打包照片，并买货运险。`,
        "zh-Hant": `${it.name["zh-Hant"]}：石材 / 玻璃件運輸途中易碎。要求打木架（有 ISPM-15 標記）、上櫃前影打包相，並買貨運保險。`,
        ja: `${it.name.ja}：石材・ガラスは輸送中に割れやすい部材です。木枠梱包（ISPM-15 表示）、積込前の梱包写真、貨物保険を指定してください。`,
      },
    }];
  });
}

function local(ctx: Ctx, m: Market): ComplianceIssue[] {
  if (m.code !== "SG" || !ctx.floorplanId?.startsWith("sg-hdb") || !ctx.placements.length) return [];
  const anchor = ctx.placements.find((p) => ["wardrobe", "shelf", "cabinet"].includes(findItem(p.itemId)?.shape ?? "")) ?? ctx.placements[0];
  return [{
    uid: anchor.uid, itemId: anchor.itemId, level: "info", kind: "local",
    message: {
      en: "HDB flat: the household shelter's walls, floor and ceiling must not be drilled or hacked. Keep wall-mounted cabinets, TV brackets and shelves off the shelter walls, and anchor tall wardrobes to other walls.",
      "zh-Hans": "组屋：防空房（household shelter）的墙、地板和天花板不能钻孔、不能敲改。挂墙柜、电视挂架和层板不要装在防空房墙上，高衣柜的防倾倒固定也要选其他墙。",
      "zh-Hant": "組屋：防空房（household shelter）嘅牆、地台同天花唔可以鑽窿、唔可以拆改。吊櫃、電視架同層板唔好裝喺防空房牆，高衣櫃嘅防傾倒固定都要揀其他牆。",
      ja: "HDB：シェルター室（household shelter）の壁・床・天井には穴あけや改造ができません。吊り戸棚やテレビ金具、棚はシェルターの壁を避け、背の高い収納は別の壁に固定してください。",
    },
  }];
}

// 美国：儿童相关的强制安全标准。即使是个人进口，没有达标的家具也同样有危险
const STURDY_H = 0.686; // 27 英寸
function usChildSafety(ctx: Ctx, m: Market): ComplianceIssue[] {
  if (m.code !== "US") return [];
  return unique(ctx).flatMap(({ p, it }): ComplianceIssue[] => {
    const at = { uid: p.uid, itemId: it.id, level: "warn" as const, kind: "local" as const };
    if (it.category === "wardrobe" && it.h >= STURDY_H)
      return [{ ...at, message: {
        en: `${it.name.en}: in the US, clothing storage 27 in or taller must meet the STURDY tip-over standard (16 CFR 1261, ASTM F2057-23) with a warning label and anchor kit. Ask the factory for the test report and kit, and anchor it to the wall.`,
        "zh-Hans": `${it.name["zh-Hans"]}：美国规定 27 英寸（约 69 厘米）以上的衣物收纳柜必须符合 STURDY 防倾倒标准（16 CFR 1261、ASTM F2057-23），带警示标签和防倾倒固定件。请工厂提供测试报告和固定件，到家后固定在墙上。`,
        "zh-Hant": `${it.name["zh-Hant"]}：美國規定 27 吋（約 69 厘米）以上嘅衣物收納櫃要符合 STURDY 防傾倒標準（16 CFR 1261、ASTM F2057-23），有警告標籤同防傾倒固定件。請工廠提供測試報告同固定件，到屋企後鎖喺牆。`,
        ja: `${it.name.ja}：米国では高さ 27 インチ以上の衣類収納は STURDY 転倒防止基準（16 CFR 1261、ASTM F2057-23）への適合と警告ラベル・固定金具が必要です。試験報告書と金具を工場に求め、壁に固定してください。`,
      } }];
    if (it.category === "crib")
      return [{ ...at, message: {
        en: `${it.name.en}: in the US, full-size cribs must meet 16 CFR 1220 and come with a Children's Product Certificate (CPC) from a CPSC-accepted lab; US crib mattresses are about 28 × 52 in. Without a CPC, buy the crib locally.`,
        "zh-Hans": `${it.name["zh-Hans"]}：美国的标准婴儿床必须符合 16 CFR 1220，并有 CPSC 认可实验室出具的儿童产品证书（CPC）；美国婴儿床垫约 28 × 52 英寸。工厂拿不出 CPC 的话，建议在当地买婴儿床。`,
        "zh-Hant": `${it.name["zh-Hant"]}：美國標準嬰兒床要符合 16 CFR 1220，仲要有 CPSC 認可實驗室出嘅兒童產品證書（CPC）；美國嬰兒床褥大約 28 × 52 吋。工廠攞唔出 CPC 嘅話，建議喺當地買。`,
        ja: `${it.name.ja}：米国のフルサイズベビーベッドは 16 CFR 1220 への適合と、CPSC 認定ラボによる児童製品証明書（CPC）が必要です。マットレスは約 28 × 52 インチ。CPC がなければ現地購入を。`,
      } }];
    if (it.category === "bunk_bed")
      return [{ ...at, message: {
        en: `${it.name.en}: in the US, bunk beds must meet 16 CFR 1513 (ASTM F1427 guard rails and entrapment gaps) and come with a Children's Product Certificate (CPC). Ask the factory for both.`,
        "zh-Hans": `${it.name["zh-Hans"]}：美国的上下铺必须符合 16 CFR 1513（ASTM F1427 护栏和防卡夹间隙），并有儿童产品证书（CPC）。请工厂两样都提供。`,
        "zh-Hant": `${it.name["zh-Hant"]}：美國嘅碌架床要符合 16 CFR 1513（ASTM F1427 圍欄同防夾間隙），仲要有兒童產品證書（CPC）。請工廠兩樣都提供。`,
        ja: `${it.name.ja}：米国の二段ベッドは 16 CFR 1513（ASTM F1427 のガードと挟み込み隙間）への適合と児童製品証明書（CPC）が必要です。工場に両方を求めてください。`,
      } }];
    return [];
  });
}

// Stage 2: Deterministic elderly/child home-safety & embedded-appliance ventilation clearance checks
function elderlyChildSafety(ctx: Ctx): ComplianceIssue[] {
  const members = ctx.household?.members;
  if (!members?.length || !ctx.placements.length) return [];
  const anchor = ctx.placements[0];
  const out: ComplianceIssue[] = [];
  const hasSenior = members.some((m) => m.age === "senior" || m.mobility !== undefined);
  const hasYoungChild = members.some((m) => m.age === "infant" || m.age === "child");

  if (hasSenior) {
    out.push({
      uid: anchor.uid,
      itemId: anchor.itemId,
      level: "warn",
      kind: "household",
      message: {
        en: "Older-adult / mobility safety: specify R10–R11 matte anti-slip wet-zone floor tiles, reinforce bathroom walls for grab bars (75–85 cm height), keep thresholds ≤ 15 mm, and fit motion night-lights along bedroom-to-bath paths.",
        "zh-Hans": "适老化安全建议：厨卫地面选 R10–R11 哑光防滑砖、卫生间马桶与淋浴旁预埋扶手加固层（离地 75–85 cm）、门洞尽量零门槛（≤ 15 mm），并在卧室至卫生间动线加装感应小夜灯。",
        "zh-Hant": "長者安全建議：廚衛地磚揀 R10–R11 防滑磚、浴室預埋扶手加固（離地 75–85 cm）、盡量零門檻（≤ 15 mm），並喺睡房去浴室動線加感應夜燈。",
        ja: "シニア・バリアフリー対策：水回り床は防滑タイル（R10〜R11）、浴室壁へ手すり下地補強（高さ 75〜85cm）、段差 15mm 以下、寝室〜トイレ間に足元センサー灯を計画してください。",
      },
    });
  }

  if (hasYoungChild) {
    out.push({
      uid: anchor.uid,
      itemId: anchor.itemId,
      level: "warn",
      kind: "household",
      message: {
        en: "Child safety: install window opening restrictors (max 10 cm gap), tamper-resistant shuttered sockets on all low outlets (30–40 cm), and soft-close / anti-pinch door stoppers.",
        "zh-Hans": "适童化安全建议：窗户加装限位器（最大开启 ≤ 10 cm 防坠落）、全屋低位插座选带安全保护门款式、房门加防夹手缓冲器并妥善收纳窗帘拉绳。",
        "zh-Hant": "兒童安全建議：窗戶加裝限位器（開口 ≤ 10 cm）、低位插座用安全保護門款、房門配防夾手緩衝器並收好窗簾拉繩。",
        ja: "チャイルドセーフティ：窓の開口ストッパー（10cm以下）、低位置コンセントの感電防止シャッター、指挟み防止ドアストッパーを設置してください。",
      },
    });
  }
  return out;
}

function applianceClearance(ctx: Ctx): ComplianceIssue[] {
  const kitchen = ctx.electric?.kitchen;
  if (!kitchen?.length || !ctx.placements.length) return [];
  const anchor = ctx.placements[0];
  const out: ComplianceIssue[] = [];

  if (kitchen.includes("oven")) {
    out.push({
      uid: anchor.uid,
      itemId: anchor.itemId,
      level: "info",
      kind: "local",
      message: {
        en: "Embedded oven / steam-oven clearance: reserve ≥ 45–50 mm rear ventilation plenum, a dedicated 20 A circuit behind an adjacent cabinet (not directly behind the oven body), and ≥ 50 mm thermal baffle if placed beside a refrigerator.",
        "zh-Hans": "嵌入式烤箱/蒸烤箱散热预留：背板后留 ≥ 45–50 mm 散热风道，20A 专线插座装在相邻柜体侧（勿装机身正后方），若紧邻冰箱须加 ≥ 50 mm 隔热板。",
        "zh-Hant": "嵌入式焗爐散熱預留：背後留 ≥ 45–50 mm 散熱位，20A 專線插座放喺隔籬櫃（勿放機背正中），鄰近雪櫃須加 ≥ 50 mm 隔熱板。",
        ja: "ビルトインオーブン放熱クリアランス：背面 45〜50mm 以上の排熱空間を確保し、専用電源は隣接キャビネット内へ配置。冷蔵庫隣接時は 50mm 以上の断熱仕切りを。",
      },
    });
  }

  if (kitchen.includes("hob")) {
    out.push({
      uid: anchor.uid,
      itemId: anchor.itemId,
      level: "info",
      kind: "local",
      message: {
        en: "Cooktop & refrigerator clearance: keep ≥ 300 mm landing space on both sides of the hob, 650–750 mm clearance to the cooker hood, and allow 50–100 mm side/top ventilation for standard refrigerators (or ≥ 5–10 mm + unobstructed kickplate for zero-clearance models).",
        "zh-Hans": "灶具与冰箱散热预留：灶台两侧留 ≥ 300 mm 备餐安全距、距油烟机 650–750 mm；普通冰箱两侧及顶部留 50–100 mm 散热缝（底部散热零嵌款也须留 5–10 mm 缝并保证踢脚板进风通畅及开门 ≥ 90° 铰链距）。",
        "zh-Hant": "爐灶與雪櫃散熱預留：爐頭兩邊留 ≥ 300 mm、離油煙機 650–750 mm；普通雪櫃兩側及頂部留 50–100 mm 散熱位（零嵌底散熱款亦須留 5–10 mm 並確保門鉸開合順暢）。",
        ja: "コンロ・冷蔵庫の離隔：コンロ両脇 300mm 以上、レンジフードまで 650〜750mm。一般冷蔵庫は側面・上部 50〜100mm の放熱隙間（前面放熱型でも 5〜10mm と扉開閉クリアランス）を確保してください。",
      },
    });
  }

  return out;
}

// Stage 4 + Villa Stage A: Level-aware Spatial Usage-Field verification
function resolveBaseFloorplan(ctx: Ctx): Floorplan | null {
  return ctx.importedFloorplan ?? PRESETS.find((p) => p.id === ctx.floorplanId) ?? findEstateFloorplan(ctx.floorplanId) ?? null;
}

function collectAllRooms(ctx: Ctx, fp: Floorplan | null): Room[] {
  const out: Room[] = [];
  const seen = new Set<string>();
  const add = (rooms?: Room[]) => {
    for (const r of rooms ?? []) {
      const k = `${r.id}:${r.kind}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(r);
      }
    }
  };
  if (ctx.levels?.enabled && ctx.levels.levels.length) {
    for (const lvl of ctx.levels.levels) {
      if (lvl.rooms?.length) add(lvl.rooms);
      else if (lvl.levelIndex === 0 && fp) add(fp.rooms);
    }
  } else if (fp) {
    add(fp.rooms);
  }
  return out;
}

function spatialClearance(ctx: Ctx): ComplianceIssue[] {
  const hasCabinets = (ctx.cabinets?.items?.some((c) => !!c.worldPos) ?? false);
  if (ctx.awaitingFloorplan || (!ctx.placements.length && !hasCabinets)) return [];
  const fp = resolveBaseFloorplan(ctx);
  if (!fp) return [];

  const levelIndices = ctx.levels?.enabled && ctx.levels.levels.length
    ? ctx.levels.levels.map((l) => l.levelIndex)
    : [0];

  const out: ComplianceIssue[] = [];
  const fallbackUid = ctx.placements[0]?.uid ?? "spatial";
  const fallbackItem = ctx.placements[0]?.itemId ?? "SPATIAL-CLEARANCE";

  for (const levelIndex of levelIndices) {
    const lvlFp = ctx.levels?.enabled ? resolveLevelFloorplan(fp, ctx.levels, levelIndex) : fp;
    const lvlPlacements = ctx.levels?.enabled ? filterPlacementsForLevel(ctx.placements, levelIndex) : ctx.placements;
    const lvlCabinetsItems = ctx.levels?.enabled ? filterCabinetsForLevel(ctx.cabinets, levelIndex) : (ctx.cabinets?.items ?? []);
    const lvlCabinets = lvlCabinetsItems.length ? { ...ctx.cabinets!, items: lvlCabinetsItems } : undefined;

    // Only inspect rooms that actually contain placed furniture or positioned custom cabinets on this floor
    const activeRoomIds = new Set<string>();
    const validIds = new Set(lvlFp.rooms.map((r) => r.id));
    for (const p of lvlPlacements) if (validIds.has(p.roomId)) activeRoomIds.add(p.roomId);
    for (const c of lvlCabinetsItems) {
      if (c.roomId && c.worldPos && validIds.has(c.roomId)) activeRoomIds.add(c.roomId);
    }
    if (!activeRoomIds.size) continue;

    const usage = analyzeFloorplanUsage(lvlFp, lvlPlacements, {
      cabinets: lvlCabinets,
      household: ctx.household,
      units: unitsOf(ctx),
      roomIds: [...activeRoomIds],
      includeBathroomFixtures: false,
    });

    for (const conflict of usage.doorSwingConflicts) {
      out.push({
        uid: conflict.obstacleId,
        itemId: conflict.obstacleItemId,
        level: "warn",
        kind: "local",
        message: conflict.message,
      });
    }

    for (const ov of usage.obstacleOverlaps) {
      out.push({
        uid: ov.aId,
        itemId: "SPATIAL-CABINET-OVERLAP",
        level: "warn",
        kind: "local",
        message: ov.message,
      });
    }

    for (const room of usage.rooms) {
      const isMobilityRoom = usage.accessibilityMode === "mobility" && room.requiredClearanceM >= 0.85;
      for (const t of room.unreachableTargets) {
        const msg = room.explain.find((e) => e.en.includes(t.label.en)) ?? {
          en: `${room.roomName.en}: blocked corridor to ${t.label.en} (${Math.round(t.bottleneckWidthM * 100)} cm < ${Math.round(t.requiredWidthM * 100)} cm).`,
          "zh-Hans": `${room.roomName["zh-Hans"]}：通往${t.label["zh-Hans"]}的动线受阻（${Math.round(t.bottleneckWidthM * 100)} cm < ${Math.round(t.requiredWidthM * 100)} cm）。`,
          "zh-Hant": `${room.roomName["zh-Hant"]}：去${t.label["zh-Hant"]}嘅動線受阻（${Math.round(t.bottleneckWidthM * 100)} cm < ${Math.round(t.requiredWidthM * 100)} cm）。`,
          ja: `${room.roomName.ja}：${t.label.ja}への動線が狭すぎます（${Math.round(t.bottleneckWidthM * 100)}cm < ${Math.round(t.requiredWidthM * 100)}cm）。`,
        };
        out.push({
          uid: t.targetId || fallbackUid,
          itemId: t.itemId ?? fallbackItem,
          level: "warn",
          kind: isMobilityRoom ? "household" : "local",
          message: msg,
        });
      }
    }
  }

  return out;
}

// Villa Stage A: Multi-Story Villa, Townhouse & Japanese Ikkodate Anti-Pitfall Rules
function villaAntiPitfalls(ctx: Ctx, m: Market): ComplianceIssue[] {
  const levels = ctx.levels;
  const fp = resolveBaseFloorplan(ctx);
  const allRooms = collectAllRooms(ctx, fp);
  const out: ComplianceIssue[] = [];
  const anchorUid = ctx.placements[0]?.uid ?? "villa-rule";
  const anchorItem = ctx.placements[0]?.itemId ?? "VILLA-GUIDE";

  // 1. 地下室防潮与新风预警 (Basement dampness, moistureproofing, dehumidifier drain & ERV ducts)
  const hasBasement =
    Boolean(levels?.enabled && levels.levels.some((l) => l.levelIndex < 0)) ||
    allRooms.some((r) => r.kind === "basement");
  if (hasBasement) {
    out.push({
      uid: anchorUid,
      itemId: "VILLA-BASEMENT-DAMP",
      level: "warn",
      kind: "climate",
      message: {
        en: "Basement damp-proofing & fresh air: avoid raw MDF/particle-board cabinetry in B1 (use moisture-resistant plywood, aluminium or porcelain). Pre-pipe a dedicated dehumidifier condensate drain and an ERV fresh-air return duct before sealing the ceiling.",
        "zh-Hans": "地下室防潮与新风预警：B1 地下层切勿使用普通颗粒板/密度板贴墙打柜（建议 ENF 防潮多层板、铝合金柜或瓷砖/石材饰面）；封吊顶前须预埋除湿机专用排水地漏与新风双向换气风管，防梅雨季返潮发霉。",
        "zh-Hant": "地庫防潮與新風預警：B1 地庫切勿使用普通顆粒板/密度板貼牆造櫃（建議 ENF 防潮多層板、鋁合金櫃或瓷磚）；封假天花前須預埋抽濕機專用排水去水及新風換氣風管，防回南天發霉。",
        ja: "地下室の防湿・換気警告：B1階では一般MDFやパーティクルボードを避け、耐湿合板・タイル仕上げを採用してください。天井施工前に除湿機専用ドレン配管と熱交換換気（ERV）ダクトを先行配管しましょう。",
      },
    });
  }

  // 2. 挑空客厅高空安装预警 (Double-height atrium curtains, chandelier hoist/scaffolding & guardrail height)
  const hasAtrium =
    Boolean(levels?.enabled && levels.voids?.some((v) => v.kind === "atrium")) ||
    allRooms.some((r) => r.kind === "void");
  if (hasAtrium) {
    out.push({
      uid: anchorUid,
      itemId: "VILLA-ATRIUM-HEIGHT",
      level: "warn",
      kind: "local",
      message: {
        en: "Double-height atrium installation & safety: 5.5–6.5 m tall windows need pre-wired high-torque motorized curtain tracks, chandeliers require scaffolding/hoist installation fees and reinforced ceiling anchors, and upper-floor atrium guardrails must be ≥ 1.05–1.10 m tall (bar spacing ≤ 110 mm).",
        "zh-Hans": "挑空客厅高空安装预警：5.5–6.5 m 通高窗帘须提前在顶棚预留强电与高扭矩电动轨道盒；挑空吊灯安装需计入满堂脚手架/电动升降器费用并做结构顶预埋加固；二层挑空走廊护栏净高须 ≥ 1.05–1.10 m（栏杆净距 ≤ 110 mm 防儿童坠落）。",
        "zh-Hant": "挑空客廳高空安裝預警：5.5–6.5 m 通高窗簾須提前喺天花預留電源及高扭矩電動路軌；挑空吊燈安裝需計入搭棚/升降架費用及結構加固；二層挑空護欄淨高須 ≥ 1.05–1.10 m（欄杆淨距 ≤ 110 mm）。",
        ja: "吹き抜け高所施工・安全警告：高さ5.5〜6.5mの窓には電動カーテン用電源と補強下地を事前施工してください。吹き抜け照明は足場・昇降装置費用を見込み、2階手すり高さは1.05〜1.10m以上（格子間隔110mm以下）を確保してください。",
      },
    });
  }

  // 3. 日本一户建专属避坑 (Narrow stair hoisting, 100V 50Hz/60Hz appliances, JIS seismic wall anchoring)
  const isJapanIkkodate =
    levels?.buildingType === "ikkodate" ||
    (m.code === "JP" && Boolean(levels?.enabled));
  if (isJapanIkkodate) {
    out.push(
      {
        uid: anchorUid,
        itemId: "VILLA-JP-STAIR-HOIST",
        level: "warn",
        kind: "access",
        message: {
          en: "Japan Ikkodate narrow timber staircase (width 78–85 cm): large assembled sofas, king beds, and tall wardrobes often cannot turn up 2F/3F stairs. Order KD knock-down modular pieces or budget for 2F balcony window crane hoisting (吊り上げ搬入).",
          "zh-Hans": "日本一户建窄楼梯搬运避坑：日式木造楼梯有效净宽通常仅 78–85 cm 且带转角，大件成品沙发、大床与高柜极难上 2F/3F。建议选购 KD 可拆装模块家具，或提前核算二层阳台窗吊装入户（吊り上げ搬入）费用。",
          "zh-Hant": "日本一戶建窄樓梯搬運避坑：日式木造樓梯有效淨闊通常得 78–85 cm 兼有轉角，大件成品梳化同高櫃好難上 2F/3F。建議揀 KD 可拆裝模組傢俬，或預留二層露台吊裝入屋（吊り上げ搬入）預算。",
          ja: "日本一戸建て狭小階段の搬入注意：木造住宅の階段有効幅（78〜85cm）では大型ソファ・高背収納が2F/3Fへ上がらない場合があります。ノックダウン（組立式）家具の選定か、2F窓からの吊り上げ搬入費を見積もってください。",
        },
      },
      {
        uid: anchorUid,
        itemId: "VILLA-JP-VOLTAGE-FREQ",
        level: "warn",
        kind: "electric",
        message: {
          en: "Japan 100V & 50Hz/60Hz appliance compatibility: Japan mains are 100V (50Hz in East Japan/Tokyo, 60Hz in West Japan/Kansai) and require PSE-certified cords/drivers. Verify dual-frequency (50/60Hz) and 100V compatibility before importing lighting or smart fixtures.",
          "zh-Hans": "日本一户建 100V 电压与 50Hz/60Hz 频率预警：日本民用电压为 100V（关东/东京 50Hz、关西/大阪 60Hz），带电灯具、智能马桶与升降桌须支持 100V 宽压、50/60Hz 通用并具备 PSE 认证，切勿直接接入国内 220V 单压电器。",
          "zh-Hant": "日本一戶建 100V 電壓與 50Hz/60Hz 頻率預警：日本民用電壓為 100V（關東/東京 50Hz、關西/大阪 60Hz），帶電燈具與智能電器須支援 100V 寬壓、50/60Hz 通用並具 PSE 認證。",
          ja: "日本100V・50Hz/60Hz電源の注意：日本の商用電源は100V（東日本50Hz／西日本60Hz）でPSE認証が必要です。照明や電動家具は100V・50/60Hz両対応かつPSE適合品か必ず確認してください。",
        },
      },
      {
        uid: anchorUid,
        itemId: "VILLA-JP-SEISMIC-ANCHOR",
        level: "warn",
        kind: "local",
        message: {
          en: "Japan JIS seismic wall-anchoring: all tall wardrobes, kitchen tall units, and bookcases (≥ 1.2 m) in timber-frame Ikkodate homes must be L-bracket anchored into timber wall studs (間柱) with quake-latch cabinet doors.",
          "zh-Hans": "日本一户建抗震墙面固定（JIS 规范）：木造住宅所有 ≥ 1.2 m 高衣柜、厨房高柜与书架必须使用 L 型抗震固定件锁入墙内木龙骨/间柱（間柱），高柜门建议加装地震自动锁扣（耐震ラッチ）防强震倾倒砸伤。",
          "zh-Hant": "日本一戶建抗震牆面固定（JIS 規範）：木造住宅所有 ≥ 1.2 m 高衣櫃、廚房高櫃與書架必須用 L 型抗震固定件鎖入木間柱（間柱），高櫃門建議加裝地震自動鎖扣防傾倒。",
          ja: "日本一戸建て耐震固定（JIS準拠）：高さ1.2m以上のワードローブ・食器棚・本棚は必ず壁内の間柱（まばしら）へ耐震L字金具で固定し、吊戸棚には耐震ラッチを設置してください。",
        },
      },
    );
  }

  // 4. 楼梯 Blondel 与安全护栏联动校验 (Surface validateStairSpec() issues across ALL levels)
  if (levels?.enabled && levels.levels.length) {
    for (const lvl of levels.levels) {
      if (!lvl.stairSpec) continue;
      const geo = computeStairGeometry(lvl.stairSpec, {
        household: ctx.household,
        ceilingHeightM: lvl.ceilingHeightM,
      });
      for (const issue of geo.validation.issues) {
        out.push({
          uid: lvl.stairSpec.id || anchorUid,
          itemId: `STAIR-L${lvl.levelIndex}-${issue.id}`,
          level: issue.level,
          kind: "local",
          message: {
            en: `[${lvl.label.en}] ${issue.message.en}`,
            "zh-Hans": `[${lvl.label["zh-Hans"]}] ${issue.message["zh-Hans"]}`,
            "zh-Hant": `[${lvl.label["zh-Hant"]}] ${issue.message["zh-Hant"]}`,
            ja: `[${lvl.label.ja}] ${issue.message.ja}`,
          },
        });
      }
    }
  }

  // 5. 户外庭院/露台耐候材质提醒 (Courtyard / terrace rooms or exterior features)
  const hasOutdoorSpace =
    allRooms.some((r) => r.kind === "courtyard" || r.kind === "terrace") ||
    Boolean(levels?.enabled && (levels.exterior?.length ?? 0) > 0);
  if (hasOutdoorSpace) {
    out.push({
      uid: anchorUid,
      itemId: "VILLA-OUTDOOR-WEATHERING",
      level: "info",
      kind: "climate",
      message: {
        en: "Outdoor courtyard & terrace weathering: specify marine-grade teak, WPC co-extruded decking, or powder-coated aluminium rather than indoor solid wood/veneers, and reserve IP65 waterproof outdoor sockets with ≥ 1.5% floor drainage slope.",
        "zh-Hans": "户外庭院与露台耐候材质提醒：庭院及屋顶露台家具与地台请选用户外防腐柚木、共挤塑木（WPC）或静电喷涂铝合金材质，切勿将室内实木/贴皮家具置于露天风吹日晒；户外电源须选 IP65 防溅盒并保证 ≥ 1.5% 排水坡度。",
        "zh-Hant": "戶外庭院與露台耐候材質提醒：庭院及屋頂露台傢俬與地台請選用戶外防腐柚木、共擠塑木（WPC）或粉體噴塗鋁合金，切勿將室內實木放喺露天日曬雨淋；戶外插座須用 IP65 防濺盒並留 ≥ 1.5% 排水坡度。",
        ja: "庭・テラスの耐候仕様の注意：屋外家具・デッキには室内用無垢材ではなく耐候チーク・人工木（WPC）・粉体塗装アルミを選定し、IP65防雨コンセントと1.5%以上の排水勾配を確保してください。",
      },
    });
  }

  void anchorItem;
  return out;
}

// Item #60: 5-Jurisdiction Adaptive MEP Standards Compliance Rules (CN / HK / MO / SG / JP + US / AU)
function regionalMepCompliance(ctx: Ctx, m: Market): ComplianceIssue[] {
  const std = resolveMepStandard(ctx.electric?.mepStandard ?? m.code);
  const anchorUid = ctx.placements[0]?.uid ?? "mep-standard";
  const isJapanIkkodate = ctx.levels?.buildingType === "ikkodate" || (m.code === "JP" && Boolean(ctx.levels?.enabled));

  const out: ComplianceIssue[] = [];
  for (const chk of std.mandatoryComplianceChecks) {
    // Avoid duplicating JP 100V voltage note when villaAntiPitfalls already emits VILLA-JP-VOLTAGE-FREQ
    if (isJapanIkkodate && chk.id === "jp-jeac8001-vvf") {
      out.push({
        uid: anchorUid,
        itemId: "MEP-STD-JP-ROSETTE",
        level: "info",
        kind: "electric",
        message: {
          en: `[${std.region} · ${chk.citation}] Ceiling lights use standard 引掛シーリング (Rosette) connectors with VVF (Black L / White N / Green E) routed in timber/ceiling cavities by a licensed 第二種電気工事士.`,
          "zh-Hans": `[${std.region} · ${chk.citation}] 顶灯采用日式「引掛シーリング」引挂灯座，壁内/吊顶空腔走 VVF 扁线（黑L/白N/绿E），须由持证「第二種電気工事士」施工。`,
          "zh-Hant": `[${std.region} · ${chk.citation}] 頂燈採用日式「引掛シーリング」燈座，空腔走 VVF 扁線（黑L/白N/綠E），須由持證「第二種電気工事士」施工。`,
          ja: `[${std.region} · ${chk.citation}] 天井照明は引掛シーリング・VVF（黒L/白N/緑E）で壁内・天井懐配線とし、第二種電気工事士が施工してください。`,
        },
      });
      continue;
    }

    const isPlumbingRule = /plumb|wsd|dsscu|pub|header|coastal/i.test(chk.id);
    out.push({
      uid: anchorUid,
      itemId: `MEP-STD-${chk.id.toUpperCase()}`,
      level: chk.level,
      kind: isPlumbingRule ? "local" : "electric",
      message: {
        en: `[${std.region} · ${chk.citation}] ${chk.title.en}: ${chk.detail.en}`,
        "zh-Hans": `[${std.region} · ${chk.citation}] ${chk.title["zh-Hans"]}：${chk.detail["zh-Hans"]}`,
        "zh-Hant": `[${std.region} · ${chk.citation}] ${chk.title["zh-Hant"]}：${chk.detail["zh-Hant"]}`,
        ja: `[${std.region} · ${chk.citation}] ${chk.title.ja}：${chk.detail.ja}`,
      },
    });
  }
  return out;
}

// Mainland China (CN) Domestic Self-Renovation Anti-Pitfall Domain Rules:
// 1. 房屋现状专项（毛坯房 / 精装微改 / 二手老房翻新）
// 2. 南北气候专项（南方梅雨回南天 / 北方集中供暖干燥 / 温和气候）
// 3. 国内装修硬红线（物业备案与施工时段 / GB 55009 开放式厨房通燃气 / 阳台配重墙禁拆 / GB/T 39600 ENF 与 GB 50325 空气验收）
function cnDomainRules(ctx: Ctx, m: Market): ComplianceIssue[] {
  if (!isDomesticMarket(m.code)) return [];
  const anchorUid = ctx.placements[0]?.uid ?? "cn-domain";
  const out: ComplianceIssue[] = [];

  // 1. 房屋现状专项
  if (ctx.renovationStatus === "rough") {
    out.push({
      uid: anchorUid,
      itemId: "CN-RENO-ROUGH",
      level: "warn",
      kind: "local",
      message: {
        en: "Bare-shell (毛坯房) handover inspection: complete a 48-hour wet-zone flood test and full wall/floor hollowness mallet check before demolition, and verify main electrical feeder gauge & water shutoff valve.",
        "zh-Hans": "毛坯房验房与闭水专项：开工前须先完成厨卫 48 小时闭水试验与全屋墙地面空鼓锤查验（空鼓及时向开发商报修整改），确认入户强电线径与水表总阀位置后再做拆改放线。",
        "zh-Hant": "毛坯房驗樓與試水專項：開工前須先完成廚衛 48 小時閉水試驗與全屋牆地面空鼓檢查，確認入戶強電線徑與水掣位置後再拆改。",
        ja: "スケルトン物件（毛坯房）検査：着工前に水回り48時間湛水試験と壁・床の打診検査（浮き確認）を実施し、幹線容量と元栓位置を確認してください。",
      },
    });
  } else if (ctx.renovationStatus === "semi_fitted") {
    out.push({
      uid: anchorUid,
      itemId: "CN-RENO-SEMIFITTED",
      level: "warn",
      kind: "local",
      message: {
        en: "Developer-fitted upgrade (精装微改): lay full protective sheeting over existing floors, skirting, entrance door & window tracks, and file demolition/MEP changes with property management against as-built developer drawings.",
        "zh-Hans": "精装微改成品保护专项：进场前务必对既有木地板、踢脚线、入户门及窗框轨道做全覆盖成品保护；局部墙体拆改或水电增位须提前向物业报备并核对精装原管线竣工图，防止误钻暗管。",
        "zh-Hant": "精裝微改成品保護專項：進場前務必保護原有地板、門窗與入戶門；局部拆改或水電改位須向物業報備並核對原管線圖紙。",
        ja: "内装済微改修（精装微改）：既存床・巾木・玄関ドア・サッシを全面養生し、間仕切り変更や電気増設は管理組合へ届出のうえ竣工図で埋設配管を確認してください。",
      },
    });
  } else if (ctx.renovationStatus === "resale") {
    out.push({
      uid: anchorUid,
      itemId: "CN-RENO-RESALE",
      level: "risk",
      kind: "local",
      message: {
        en: "Older resale remodel (二手老房翻新): replace aged aluminium wiring or undersized 2.5mm² main feeds entirely, inspect cast-iron drain stacks/traps for corrosion, and strip & re-waterproof kitchens/baths with a 48h flood test.",
        "zh-Hans": "二手老房翻新安全专项：老旧房源须彻底排查并全换老化铝线或偏细 2.5mm² 强电干线、检修老旧铸铁排水立管与存水弯，并铲除原厨卫基层重做两遍防水及 48 小时闭水试验。",
        "zh-Hant": "二手舊樓翻新安全專項：老舊單位須全換老化鋁線或過細 2.5mm² 強電幹線、檢修生鏽鑄鐵排水管，並重做廚衛兩遍防水及 48 小時試水。",
        ja: "中古マンション全面改修（老房翻新）：老朽アルミ線や2.5mm²以下の幹線を全面交換し、鋳鉄排水管の腐食点検と水回り防水の再施工・48時間湛水試験を実施してください。",
      },
    });
  }

  // 2. 南北气候专项
  if (ctx.climateZone === "south_humid") {
    out.push({
      uid: anchorUid,
      itemId: "CN-CLIMATE-SOUTH-HUMID",
      level: "warn",
      kind: "climate",
      message: {
        en: "South China humid / Meiyu / Huinantian climate (南方梅雨回南天): specify 1.0mm PUR moisture-sealed edge banding + ENF multi-layer plywood for custom cabinets, mould-resistant epoxy tile grout in wet zones, and plan dehumidifier drainage.",
        "zh-Hans": "南方梅雨回南天防潮专项：全屋定制柜强烈建议采用 1.0mm PUR 防潮封边 + ENF 多层实木板（尤其厨卫与阳台柜），厨卫瓷砖选用防霉环氧彩砂美缝，梅雨季配合除湿机防止板材吸潮变形发霉。",
        "zh-Hant": "南方梅雨回南天防潮專項：全屋訂造櫃建議採用 1.0mm PUR 防潮封邊 + ENF 多層實木板，廚衛磁磚選用防霉環氧彩砂美縫並配合抽濕機。",
        ja: "中国南部多湿・梅雨対策：造作収納は1.0mm PUR耐湿エッジ＋ENF多層合板、水回り目地は防カビエポキシ目地材を指定し、除湿対策を計画してください。",
      },
    });
  } else if (ctx.climateZone === "north_dry") {
    out.push({
      uid: anchorUid,
      itemId: "CN-CLIMATE-NORTH-DRY",
      level: "warn",
      kind: "climate",
      message: {
        en: "North China central heating / dry winter (北方供暖干燥): control solid-wood furniture moisture content to 8–10% to prevent winter cracking, and use underfloor-heating-rated engineered wood or SPC flooring (avoid thick solid timber over UFH).",
        "zh-Hans": "北方集中供暖干燥防裂专项：实木家具出厂含水率须严格控制在 8%–10% 并预留伸缩缝防冬季暖气季开裂；地暖区域务必选用地暖专用实木复合地板、强化复合或 SPC 锁扣地板（慎用普通厚实木地板）。",
        "zh-Hant": "北方集中供暖乾燥防裂專項：實木傢俬含水率須控於 8%–10% 防開裂；地暖區域須選用地暖專用實木複合或 SPC 地板。",
        ja: "中国北部集中暖房・乾燥対策：無垢家具の含水率を8〜10%に抑えて冬場の割れを防ぎ、床暖房エリアは床暖対応の複合フローリングまたはSPC床材を選定してください。",
      },
    });
  } else if (ctx.climateZone === "temperate") {
    out.push({
      uid: anchorUid,
      itemId: "CN-CLIMATE-TEMPERATE",
      level: "info",
      kind: "climate",
      message: {
        en: "Temperate Mainland China climate: keep solid-wood moisture content at 10–12% and ensure PUR edge sealing on kitchen/bath cabinetry.",
        "zh-Hans": "温和气候通配建议：实木家具含水率控制在 10%–12%，厨卫与阳台定制柜做好防潮 PUR 封边，完工保持正常通风换气即可。",
        "zh-Hant": "溫和氣候建議：實木傢俬含水率控制於 10%–12%，廚衛與露台訂造櫃做好 PUR 防潮封邊。",
        ja: "温暖気候の推奨仕様：無垢材含水率は10〜12%、水回り収納はPUR耐湿エッジ処理を指定してください。",
      },
    });
  }

  // 3. 国内装修硬红线（始终为 CN 触发）
  out.push(
    {
      uid: anchorUid,
      itemId: "CN-REDLINE-PROPERTY-FILING",
      level: "warn",
      kind: "local",
      message: {
        en: "[CN Mandatory · Property Filing] Register renovation plans and contractor credentials with community property management before starting work, and strictly observe statutory quiet hours (typically weekdays 08:00–12:00 & 14:00–18:00, no noisy work on weekends/holidays).",
        "zh-Hans": "【国内装修硬红线 · 物业备案】开工前须向小区物业办理装修登记备案并提交拆改图与施工方资质，严格遵守小区及地方施工时段规定（通常工作日 08:00–12:00、14:00–18:00，周末及法定节假日禁止敲打电钻）。",
        "zh-Hant": "【內地裝修紅線 · 物業備案】開工前須向小區物業辦理裝修登記備案並嚴格遵守法定施工時段（工作日白天施工，週末節假日禁噪）。",
        ja: "【中国国内規定・管理組合届出】着工前に管理会社へ改装届と図面を提出し、法定作業時間（平日日中のみ・土日祝の騒音作業禁止）を厳守してください。",
      },
    },
    {
      uid: anchorUid,
      itemId: "CN-REDLINE-GB55009-GAS",
      level: "risk",
      kind: "local",
      message: {
        en: "[CN Mandatory · GB 55009 Gas Code] Open-plan kitchens require a closable sliding partition door and/or an interlocked gas leak detector with automatic shutoff valve per GB 55009; otherwise the local gas utility will refuse gas turn-on.",
        "zh-Hans": "【国内装修硬红线 · GB 55009 燃气规范】开放式厨房通燃气须严格符合国家强制规范 GB 55009《燃气工程项目规范》：须设置可闭合移门（点火验收时闭合）或按当地燃气公司要求安装燃气泄漏联动报警器与自动切断阀，否则燃气公司有权拒绝通气。",
        "zh-Hant": "【內地裝修紅線 · GB 55009 燃氣規範】開放式廚房通燃氣須依 GB 55009《燃氣工程項目規範》設可閉合趟門或燃氣聯動報警切斷裝置，否則燃氣公司可拒絕通氣。",
        ja: "【中国強制規定・GB 55009 ガス規範】オープンキッチンでのガス開栓には GB 55009 に基づき、閉鎖可能な引戸またはガス漏れ連動警報遮断装置の設置が必要です。",
      },
    },
    {
      uid: anchorUid,
      itemId: "CN-REDLINE-BALCONY-COUNTERWEIGHT",
      level: "risk",
      kind: "local",
      message: {
        en: "[CN Mandatory · Structural Safety] Never demolish cantilevered-balcony counterweight walls (阳台配重墙) or structural shear/load-bearing walls under the Residential Interior Decoration Management Measures.",
        "zh-Hans": "【国内装修硬红线 · 阳台配重墙禁拆】依据《住宅室内装饰装修管理办法》，严禁拆除承重墙、剪力墙及半挑阳台窗下方的配重墙（压梁墙）；擅拆配重墙将破坏悬挑结构平衡并面临责令复原与行政处罚。",
        "zh-Hant": "【內地裝修紅線 · 露台配重牆禁拆】依《住宅室內裝飾裝修管理辦法》，嚴禁拆除承重牆及半挑露台窗下配重牆，免危及結構安全。",
        ja: "【中国強制規定・構造安全】《住宅室内装飾装修管理弁法》により、耐力壁およびキャンチレバー式バルコニーのカウンターウェイト壁（配重牆）の解体は厳禁です。",
      },
    },
    {
      uid: anchorUid,
      itemId: "CN-REDLINE-ENF-GB50325",
      level: "warn",
      kind: "local",
      message: {
        en: "[CN Eco Redline · GB/T 39600 ENF & GB 50325] Lock GB/T 39600-2021 ENF grade (formaldehyde ≤0.025 mg/m³) into every cabinetry contract, and pass a GB 50325-2020 indoor air quality test (formaldehyde/TVOC after 1h window closure) before move-in.",
        "zh-Hans": "【国内环保红线 · GB/T 39600 ENF / GB 50325】全屋定制板材务必在合同中锁死国标 GB/T 39600-2021 ENF 级（甲醛释放量 ≤0.025 mg/m³）并核验板件喷码；完工入住前按 GB 50325-2020 闭窗 1 小时做室内甲醛与 TVOC 检测达标再入住。",
        "zh-Hant": "【內地環保紅線 · GB/T 39600 ENF / GB 50325】訂造板材須於合約鎖死國標 ENF 級（≤0.025 mg/m³），完工後依 GB 50325 做室內空氣檢測達標先入伙。",
        ja: "【中国環境基準・GB/T 39600 ENF / GB 50325】造作家具は中国国標 ENF 等級（ホルムアルデヒド ≤0.025 mg/m³）を契約明記し、竣工後は GB 50325 準拠の室内空気検査合格後に入居してください。",
      },
    },
  );

  return out;
}

export function checkRules(ctx: Ctx): ComplianceIssue[] {
  const m = findMarket(ctx.market);
  if (!m) return [];
  const raw = [
    ...bedSize(ctx, m),
    ...climate(ctx, m),
    ...fiber(ctx, m),
    ...fragile(ctx, m),
    ...local(ctx, m),
    ...usChildSafety(ctx, m),
    ...checkHousehold({ ...ctx, units: unitsOf(ctx), market: m.code }),
    ...elderlyChildSafety(ctx),
    ...applianceClearance(ctx),
    ...spatialClearance(ctx),
    ...villaAntiPitfalls(ctx, m),
    ...regionalMepCompliance(ctx, m),
    ...cnDomainRules(ctx, m),
  ];
  // Deduplicate by itemId + message.en so no duplicate regional rule cards appear
  const seen = new Set<string>();
  return raw.filter((issue) => {
    const key = `${issue.itemId}|${issue.message.en}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** 询价单里要写给工厂的定制要求（简体中文） */
export function factoryRequirements(items: CatalogItem[], m: Market, household?: Household): string[] {
  const out: string[] = [];
  if (m.code === "US") {
    for (const it of items.filter((x) => x.category === "wardrobe" && x.h >= STURDY_H)) out.push(`「${it.id}」：目的地美国，衣物收纳柜须符合 STURDY 防倾倒标准（16 CFR 1261 / ASTM F2057-23），请提供第三方测试报告、警示标签和防倾倒固定件。`);
    for (const it of items.filter((x) => x.category === "crib" || x.category === "bunk_bed"))
      out.push(`「${it.id}」：目的地美国，${it.category === "crib" ? "婴儿床须符合 16 CFR 1220" : "上下铺须符合 16 CFR 1513 / ASTM F1427"}，请提供 CPSC 认可实验室测试报告和儿童产品证书（CPC），没有的话请说明。`);
  }
  out.push(...memberRequirements(items, household));
  const domestic = isDomesticMarket(m.code);
  for (const it of items) {
    if (it.mattress && !bedFits(m, it.mattress)) {
      const b = nearestBed(m, it.mattress[0]);
      const inch = m.code === "US" ? `（${fmtCm([b.w, b.l], "imperial")}）` : "";
      out.push(`床「${it.id}」：目的地常用床垫为 ${b.name} ${b.w}×${b.l}cm${inch}，请按此尺寸定做床架内框（默认 ${it.mattress[0]}×${it.mattress[1]}cm 不适用），并注明加价。`);
    }
    if (!domestic && FIBER.test(it.material)) out.push(`「${it.id}」为天然纤维材质：请做防霉防虫处理，并提供熏蒸或热处理证明${m.code === "AU" ? "（澳洲检疫必需）" : ""}。`);
    if (FRAGILE.test(it.material)) {
      out.push(
        domestic
          ? `「${it.id}」含石材 / 玻璃：国内专线发运请加打防撞木框与加厚护角，发货前拍打包照片（无需出口熏蒸）。`
          : `「${it.id}」含石材 / 玻璃：请打木架（ISPM-15 标识），装柜前拍打包照片。`,
      );
    }
  }
  return out;
}
