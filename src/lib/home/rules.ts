// 落单前检查的规则库（确定性规则，不靠模型）：床垫尺寸标准、气候、天然纤维检疫、易碎件、当地房屋限制。
// 电器合规和送货入屋在 budget.ts。每条规则独立，返回 ComplianceIssue；规则内容是示意，正式使用前须按当地规定核实。
import { findItem } from "./catalog";
import { findMarket } from "./markets";
import { checkHousehold } from "./household";
import { memberRequirements } from "./members";
import { PRESETS } from "./presets";
import { analyzeFloorplanUsage } from "./spatial";
import { fmtCm, unitsOf } from "./units";
import type { CabinetSettings } from "./cabinet/types";
import type { CatalogItem, ComplianceIssue, ElectricSettings, Floorplan, Household, ImportedFloorplan, Market, Placement, Units } from "./types";

type Ctx = { placements: Placement[]; market: string; floorplanId?: string; importedFloorplan?: ImportedFloorplan; awaitingFloorplan?: true; units?: Units; household?: Household; electric?: Partial<ElectricSettings>; north?: number; cabinets?: CabinetSettings };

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

function fragile(ctx: Ctx): ComplianceIssue[] {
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

// Stage 4: Spatial Usage-Field verification (angled walls, door-swing arcs, custom cabinet overlaps & continuous corridor reachability)
function spatialClearance(ctx: Ctx): ComplianceIssue[] {
  const hasCabinets = (ctx.cabinets?.items?.some((c) => !!c.worldPos) ?? false);
  if (ctx.awaitingFloorplan || (!ctx.placements.length && !hasCabinets)) return [];
  const fp: Floorplan | null = ctx.importedFloorplan ?? PRESETS.find((p) => p.id === ctx.floorplanId) ?? null;
  if (!fp) return [];

  // Only inspect rooms that actually contain placed furniture or positioned custom cabinets
  const activeRoomIds = new Set<string>();
  for (const p of ctx.placements) activeRoomIds.add(p.roomId);
  for (const c of ctx.cabinets?.items ?? []) {
    if (c.roomId && c.worldPos) activeRoomIds.add(c.roomId);
  }
  if (!activeRoomIds.size) return [];

  const usage = analyzeFloorplanUsage(fp, ctx.placements, {
    cabinets: ctx.cabinets,
    household: ctx.household,
    units: unitsOf(ctx),
    roomIds: [...activeRoomIds],
    includeBathroomFixtures: false,
  });

  const out: ComplianceIssue[] = [];
  const fallbackUid = ctx.placements[0]?.uid ?? "spatial";
  const fallbackItem = ctx.placements[0]?.itemId ?? "SPATIAL-CLEARANCE";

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

  return out;
}

export function checkRules(ctx: Ctx): ComplianceIssue[] {
  const m = findMarket(ctx.market);
  if (!m) return [];
  return [
    ...bedSize(ctx, m),
    ...climate(ctx, m),
    ...fiber(ctx, m),
    ...fragile(ctx),
    ...local(ctx, m),
    ...usChildSafety(ctx, m),
    ...checkHousehold({ ...ctx, units: unitsOf(ctx), market: m.code }),
    ...elderlyChildSafety(ctx),
    ...applianceClearance(ctx),
    ...spatialClearance(ctx),
  ];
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
  for (const it of items) {
    if (it.mattress && !bedFits(m, it.mattress)) {
      const b = nearestBed(m, it.mattress[0]);
      const inch = m.code === "US" ? `（${fmtCm([b.w, b.l], "imperial")}）` : "";
      out.push(`床「${it.id}」：目的地常用床垫为 ${b.name} ${b.w}×${b.l}cm${inch}，请按此尺寸定做床架内框（默认 ${it.mattress[0]}×${it.mattress[1]}cm 不适用），并注明加价。`);
    }
    if (FIBER.test(it.material)) out.push(`「${it.id}」为天然纤维材质：请做防霉防虫处理，并提供熏蒸或热处理证明${m.code === "AU" ? "（澳洲检疫必需）" : ""}。`);
    if (FRAGILE.test(it.material)) out.push(`「${it.id}」含石材 / 玻璃：请打木架（ISPM-15 标识），装柜前拍打包照片。`);
  }
  return out;
}
