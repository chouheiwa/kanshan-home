// 验货清单（简体中文，发给工厂 / 第三方验货员）、到货验收清单（业主的语言）与硬装分阶段现场验收清单（4语，与 timeline.ts 联动）。纯规则。
import { findItem } from "./catalog";
import { tr } from "./electric/labels";
import { findMarket, isDomesticMarket } from "./markets";
import { bedFits, nearestBed } from "./rules";
import { buildRfqs } from "./rfq";
import { validDate, type Timeline } from "./timeline";
import type { Design, Floorplan, I18n, Lang } from "./types";

export type QcSection = { rfqNo: string; factory: string; items: { id: string; name: string; qty: number; checks: string[] }[] };

export const QC_GENERAL = [
  "按询价单逐项核对型号、数量，抽检比例不低于 20%（每款至少 1 件）。",
  "尺寸：长宽高与询价单规格相差不超过 ±5mm，拍卷尺对着实物的照片。",
  "颜色和材质：与确认过的面料 / 木色小样同光源对比拍照。",
  "表面：无划痕、裂纹、鼓包、色差、漆面流挂；拼缝平整。",
  "包装：出口五层瓦楞纸箱、护角、珍珠棉；外箱唛头写订单号和箱号；装箱单与实物一致。",
  "木架 / 托盘：优先用免熏蒸夹板（胶合板）木架；如用原木必须带 ISPM-15（IPPC）熏蒸标识。",
  "出货前把以上照片发给业主远程确认，业主书面确认后再收尾款。",
];

export const QC_GENERAL_CN = [
  "按询价单逐项核对型号、数量与材质颜色，每款出厂前至少抽检 1 件实物拍照。",
  "尺寸：长宽高与复尺/询价规格相差不超过 ±5mm，拍卷尺对着实物的照片。",
  "环保与材质：板材核对国标 GB/T 39600 ENF 级喷码与检测报告，面料/木色与确认小样同光源对比。",
  "表面与工艺：无划痕、裂纹、鼓包、色差、漆面流挂；PUR 封边平整无溢胶。",
  "国内防撞包装：加厚五层瓦楞纸箱 + 护角 + 珍珠棉，石材/玻璃易碎件加打防撞木框，外箱标明房间与件数（无需出口熏蒸）。",
  "出货前把以上照片发给业主远程确认，业主书面确认后再收尾款并发国内专线。",
];

/** 发给工厂的「大货前索要面料 / 木皮色卡小样」模板（简体中文，微信直接粘贴）：几十块空运小样，避免整屋色差翻车。 */
export function swatchRequest(d: Design): { rfqNo: string; factory: string; text: string }[] {
  const m = findMarket(d.market)!;
  const domestic = isDomesticMarket(m.code);
  return buildRfqs(d).map((r) => {
    const items = r.lines.map((l) => `- ${l.nameCN}（${l.item.id}，材质：${l.item.material}）`).join("\n");
    const text = [
      domestic
        ? `你好，关于询价单 ${r.no}，大货正式下单前想先确认颜色和质感，请帮寄一份小样（面料色卡 / 木皮样板 / 板材小块）给我（顺丰到付即可）：`
        : `你好，关于询价单 ${r.no}，大货正式下单前想先确认颜色和质感，请帮寄一份小样（面料色卡 / 木皮样板 / 皮革小片）到${m.name["zh-Hans"]}，快递费我来付：`,
      items,
      `1. 每块小样背面请标明对应款号与颜色编号；`,
      domestic
        ? `2. 如含板材或烤漆件，请一并说明环保等级（需国标 GB/T 39600 ENF 级）和检测报告；`
        : `2. 如含板材或烤漆件，请一并说明环保等级（E0 / ENF）和检测报告；`,
      `收到小样确认颜色无误后我们立即签单付定金。谢谢！`,
    ].join("\n");
    return { rfqNo: r.no, factory: r.factory, text };
  });
}

/** 发给工厂的「发货前照片确认」模板（简体中文，微信直接粘贴）：业主不用飞佛山，照片核对后再付尾款。 */
export function photoRequest(d: Design): { rfqNo: string; factory: string; text: string }[] {
  const m = findMarket(d.market)!;
  const domestic = isDomesticMarket(m.code);
  return buildRfqs(d).map((r) => {
    const lines = r.lines.map((l) => `- ${l.nameCN} ×${l.qty}（${l.item.id}）`).join("\n");
    const electric = r.lines.some((l) => l.item.electric);
    const wood = r.lines.some((l) => /oak|walnut|pine|beech|ash|wood/i.test(l.item.material));
    let n = 3;
    const extra: string[] = [];
    if (electric) {
      extra.push(
        domestic
          ? `${n++}. 带电产品：国标 220V 铭牌与 CCC（3C）认证标识照片 + 通电测试视频；`
          : `${n++}. 带电产品：铭牌照片（电压 ${m.voltage}、插头 ${m.plug}）+ 通电测试视频，随货附 ${m.electricCert} 认证文件；`,
      );
    }
    if (wood) {
      const targetRange = domestic && d.climateZone === "north_dry" ? "8%–10%（北方供暖防开裂）" : "10%–12%";
      extra.push(`${n++}. 实木件：含水率仪测 3 个点的读数照片（要求 ${targetRange}）；`);
    }
    extra.push(
      domestic
        ? `${n++}. 国内防撞包装照：加厚五层纸箱 + 护角 + 珍珠棉，易碎件防撞木框照片；`
        : `${n++}. 包装照：五层瓦楞纸箱 + 护角，外箱唛头（订单号 + 箱号）；木架 / 托盘的 ISPM-15 标识；`,
    );
    extra.push(`${n}. 发货件数清单照片。`);
    const text = [
      `你好，订单 ${r.no} 出货前请拍以下照片发我确认，我确认后再付尾款：`,
      `本单商品：`,
      lines,
      `1. 每款整体照（正面 + 侧面），卷尺对着实物拍长宽高；`,
      `2. 细节照：缝线 / 拼缝、五金件、脚部；`,
      ...extra,
      `照片请按款号命名。谢谢！`,
    ].join("\n");
    return { rfqNo: r.no, factory: r.factory, text };
  });
}

export function qcChecklist(d: Design): QcSection[] {
  const m = findMarket(d.market)!;
  const domestic = isDomesticMarket(m.code);
  return buildRfqs(d).map((r) => ({
    rfqNo: r.no,
    factory: r.factory,
    items: r.lines.map((l) => {
      const it = l.item;
      const checks: string[] = [];
      if (/oak|walnut|pine|beech|ash|wood/i.test(it.material)) {
        const range = domestic && d.climateZone === "north_dry" ? "8%–10%（北方供暖干燥防开裂）" : `10%–12%${m.humid || d.climateZone === "south_humid" ? "（湿热地区防潮防发霉）" : ""}`;
        checks.push(`实木含水率用含水率仪测 3 个点，要求 ${range}。`);
      }
      if (["sofa", "chair"].includes(it.shape) && !it.electric) checks.push("坐垫回弹、缝线均匀无跳线，坐上去无异响；脚垫齐全、四脚不晃。");
      if (["wardrobe", "cabinet", "nightstand", "desk"].includes(it.shape)) checks.push("门板、抽屉开合顺滑，对缝均匀；铰链、滑轨品牌与报价一致；配齐安装五金和说明书。");
      if (it.shape === "bed") {
        checks.push("床板条间距不大于 7cm，排骨架无开裂；床头与床架连接件配齐。");
        if (it.mattress && !bedFits(m, it.mattress)) {
          const b = nearestBed(m, it.mattress[0]);
          checks.push(`内框尺寸按目的地 ${b.name} ${b.w}×${b.l}cm 床垫定做，实测内框宽、长。`);
        }
      }
      if (it.shape === "table") checks.push("台面平整、无翘曲；桌脚着地平稳；石材 / 玻璃台面检查崩边。");
      if (it.shape === "rug") checks.push("尺寸、毛高、背胶无异味；边缘锁边牢固。");
      if (it.electric) {
        checks.push(
          domestic
            ? `通电测试；核对国标 220V 铭牌与 CCC（3C）强制认证标识。`
            : `通电测试；铭牌电压写 ${m.voltage}、插头为 ${m.plug}；随货附 ${m.electricCert} 认证文件。`,
        );
      }
      if (/marble|sintered stone|glass/i.test(it.material)) {
        checks.push(domestic ? "易碎件：国内专线单独加打防撞木框与四角护边，拍打包过程照片。" : "易碎件：单独木架包装，四角加固，拍打包过程照片。");
      }
      if (/rattan|bamboo|jute|paper cord/i.test(it.material)) {
        checks.push(domestic ? "天然纤维：无霉点、虫眼与异味，编织牢固无毛刺。" : "天然纤维：无霉点、虫眼；附熏蒸或热处理证明。");
      }
      return { id: it.id, name: l.nameCN, qty: l.qty, checks };
    }),
  }));
}

const ARRIVAL: Record<Lang, (n: number, boxes: number) => string[]> = {
  en: (n, boxes) => [
    `Before signing, count the cartons against the packing list (about ${boxes} cartons for ${n} items) and photograph any crushed or wet carton with the delivery note.`,
    "Film an unboxing video for every carton without cutting — it is your evidence for insurance claims.",
    "Measure each piece against the shopping list; check colour, hardware and that all fittings and manuals are there.",
    "Plug in and test every lamp or electrical item before the installer leaves.",
    "Report any damage to the freight forwarder and the insurer within 48 hours, with photos, the video and the packing list.",
    "Keep spare parts (screws, felt pads, touch-up pen), confirm the crew removes wooden crates (HDB bins don't take them), and ventilate board / lacquer items for 7–14 days in humid weather.",
  ],
  "zh-Hans": (n, boxes) => [
    `签收前按装箱单点数（${n} 件家具约 ${boxes} 箱），外箱压坏、受潮的当场拍照，并在签收单上注明。`,
    "每一箱拆箱都拍连续视频，不剪辑——这是保险理赔的证据。",
    "对着采购清单量尺寸，核对颜色、五金，安装配件和说明书是否齐全。",
    "灯具和带电产品在安装师傅离开前通电测试。",
    "发现破损，48 小时内带照片、视频和装箱单通知货代和保险公司。",
    "留好备用件（螺丝、脚垫、补漆笔），确认派送师傅拆完木架并带走废木垃圾（组屋垃圾槽不收大木架）；含板材或烤漆件在湿热天气建议通风散味 7–14 天再入住。",
  ],
  "zh-Hant": (n, boxes) => [
    `簽收前按裝箱單點數（${n} 件傢俬大約 ${boxes} 箱），外箱壓爛、受潮嘅當場影相，喺簽收單上註明。`,
    "每一箱拆箱都影連續片，唔好剪接——呢個係保險索償嘅證據。",
    "對住採購清單度尺寸，核對顏色、五金，安裝配件同說明書齊唔齊。",
    "燈具同帶電產品喺安裝師傅走之前通電試。",
    "發現損壞，48 小時內帶相、片同裝箱單通知貨代同保險公司。",
    "留好後備件（螺絲、腳墊、補油筆），確認派送師傅拆完木架並帶走廢木垃圾（組屋垃圾槽唔收大木架）；含板材或烤漆件喺濕熱天氣建議通風散味 7–14 日先入伙。",
  ],
  ja: (n, boxes) => [
    `受領前にパッキングリストと箱数を照合し（家具 ${n} 点で約 ${boxes} 箱）、つぶれ・濡れのある箱は写真を撮って受領書に記載してください。`,
    "開梱はすべて途切れない動画で撮影してください。保険請求の証拠になります。",
    "購入リストと寸法・色・金具を照合し、付属品と説明書がそろっているか確認します。",
    "照明・電気製品は施工業者が帰る前に通電テストをします。",
    "破損は 48 時間以内に、写真・動画・パッキングリストを添えてフォワーダーと保険会社へ連絡します。",
    "予備部品を保管し、木枠の解体・廃材回収（HDBの一般ごみ不可）まで確認してください。高温多湿では合板・塗装家具を7〜14日換気すると安心です。",
  ],
};

const ARRIVAL_CN: Record<Lang, (n: number, boxes: number) => string[]> = {
  en: (n, boxes) => [
    `Before signing, count cartons against the delivery note (~${boxes} cartons for ${n} items) and photograph any dented or crushed packaging with the driver present.`,
    "Record a continuous unboxing video for fragile stone/glass pieces so the factory can expedite free replacement if damaged in domestic transit.",
    "Verify dimensions, colour, ENF board markings, and soft-close hardware against the RFQ before the installer leaves.",
    "Plug in and test every 220V/3C electrical item on site before signing installation completion.",
    "Report any transit scratch or missing part to the factory within 48 hours for free touch-up/replacement under domestic warranty.",
    "Confirm installers clear cartons and wooden frames to the community's designated bulky-waste area, and ventilate + pass GB 50325 indoor air testing before move-in.",
  ],
  "zh-Hans": (n, boxes) => [
    `签收前按发货清单逐件点数（${n} 件家具约 ${boxes} 箱），外箱破损、磕碰或受潮的当场拍照并在物流签收单上注明。`,
    "石材/玻璃等易碎件拆箱请拍连续视频，便于国内专线破损包赔或工厂免费补发。",
    "对着询价单量尺寸，核对颜色、五金品牌与 ENF 板材标码，安装调平门缝无歪斜再让师傅离开。",
    "灯具和国标 220V/3C 带电产品在安装师傅离开前当场通电测试。",
    "发现运输磕碰或少件，48 小时内带照片、视频联系工厂售后安排补件或美容师傅上门修复。",
    "确认送装师傅把纸箱与拆下的木框清理至小区指定建筑/大件垃圾点；全屋软硬装就位后充分通风，建议按 GB 50325 测甲醛/TVOC 达标后入住。",
  ],
  "zh-Hant": (n, boxes) => [
    `簽收前按發貨清單點數（${n} 件傢俬約 ${boxes} 箱），外箱破損當場拍照註明。`,
    "易碎件拆箱拍連續影片，方便國內物流破損包賠或工廠免費補發。",
    "對照詢價單核對尺寸、顏色、五金及 ENF 板材標碼，門縫調平後再確認完工。",
    "國標 220V/3C 帶電產品在安裝師傅離開前當場通電測試。",
    "發現磕碰或漏件，48 小時內聯絡工廠安排補件或上門修復。",
    "確認師傅清理紙箱與木框至小區指定垃圾點，並按 GB 50325 通風檢測達標後入伙。",
  ],
  ja: (n, boxes) => [
    `受取前に荷数を確認し（家具 ${n} 点・約 ${boxes} 箱）、外箱の破損はその場で写真撮影・記載してください。`,
    "石材・ガラス等の壊れ物は開梱動画を撮影し、国内輸送破損時の無償再送に備えます。",
    "寸法・色・金物・ENF等級を確認し、扉の建付け調整完了まで施工業者と立会います。",
    "220V・3C認証の電気製品は設置完了前に通電テストを行ってください。",
    "傷・不足部材は48時間以内に工場へ連絡し補修または再送を手配します。",
    "梱包材・木枠をマンション指定場所へ搬出し、GB 50325基準の換気・空気検査後に入居してください。",
  ],
};

/** 到货验收清单：按件数估算箱数（拆装件约 2 箱，其他 1 箱） */
export function arrivalChecklist(d: Design, lang: Lang): string[] {
  const boxes = d.placements.reduce((s, p) => s + (["bed", "wardrobe", "desk", "table", "shelf"].includes(findItem(p.itemId)?.shape ?? "") ? 2 : 1), 0);
  return (isDomesticMarket(d.market) ? ARRIVAL_CN : ARRIVAL)[lang](d.placements.length, boxes);
}

// ---------- Stage 2 + 4-Stage Expansion: Phased On-Site Renovation Inspection Checklists (9 phases tied to timeline.ts) ----------

export const RENO_PHASES = [
  "demolition",
  "mep_rough_in",
  "waterproofing",
  "tiling",
  "carpentry",
  "painting",
  "handover",
  "soft_decor",
  "furnishing",
] as const;
export type RenoPhase = (typeof RENO_PHASES)[number];

export type SiteCheckItem = {
  id: string;
  text: I18n;
  threshold?: string;
  critical: boolean;
  rooms?: string[];
};

export type PhasedChecklist = {
  phase: RenoPhase;
  title: I18n;
  /** Offset in days before move-in (approximate site schedule) */
  daysBeforeMoveIn: number;
  /** Target inspection date YYYY-MM-DD derived from moveIn or timeline */
  targetDate?: string;
  /** Linked furniture/order milestone from timeline.ts */
  linkedTimelineStep: "rfq" | "order" | "production" | "qc" | "warehouse" | "depart" | "arrive" | "deliver" | "movein";
  items: SiteCheckItem[];
};

const DAY_MS = 86_400_000;
function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const t = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(t)) return isoDate;
  return new Date(t + deltaDays * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Generate the 7-phase on-site renovation inspection checklists tailored to the home's rooms,
 * destination market (e.g. SG HDB shelter/LEW), underfloor heating option, and move-in timeline.
 */
export function phasedRenovationChecklists(
  d: Pick<Design, "market" | "moveIn" | "electric" | "renovationStatus" | "climateZone">,
  fp?: Pick<Floorplan, "rooms"> | null,
  opts: { timeline?: Timeline; moveIn?: string } = {},
): PhasedChecklist[] {
  const market = d.market.toUpperCase();
  const domestic = isDomesticMarket(market);
  const moveIn = opts.moveIn ?? opts.timeline?.moveIn ?? (validDate(d.moveIn) ? d.moveIn : undefined);
  const wetRooms = fp ? fp.rooms.filter((r) => r.kind === "bathroom" || r.kind === "kitchen" || r.kind === "balcony") : [];
  const wetRoomIds = wetRooms.map((r) => r.id);
  const wetNamesEn = wetRooms.map((r) => r.name.en).join(", ") || "bathrooms & kitchen";
  const wetNamesZh = wetRooms.map((r) => r.name["zh-Hans"]).join("、") || "厨卫";
  const wetNamesHant = wetRooms.map((r) => r.name["zh-Hant"]).join("、") || "廚衛";
  const wetNamesJa = wetRooms.map((r) => r.name.ja).join("・") || "浴室・キッチン";
  const hasHeating = !!d.electric?.heating?.enabled;

  const dateFor = (daysBefore: number) => (moveIn && validDate(moveIn) ? shiftIsoDate(moveIn, -daysBefore) : undefined);

  return [
    {
      phase: "demolition",
      title: tr("Phase 1 · Demolition & Site Protection", "阶段 1 · 拆改与成品保护验收", "階段 1 · 清拆與成品保護驗收", "第1段階・解体と養生検査"),
      daysBeforeMoveIn: 65,
      targetDate: dateFor(65),
      linkedTimelineStep: "rfq",
      items: [
        {
          id: "demo_loadbearing",
          critical: true,
          text: tr(
            market === "SG"
              ? "Confirm zero hacking/drilling on structural columns, beams, and the HDB household shelter; verify HDB hacking permit is posted on site."
              : domestic
                ? "Confirm property management renovation filing is complete and zero cutting of load-bearing walls, shear walls, or cantilevered-balcony counterweight walls (阳台配重墙)."
                : "Verify zero cutting of structural load-bearing walls, columns, or beams, and confirm building management permit is displayed.",
            market === "SG"
              ? "确认承重梁柱与组屋防空房（Household Shelter）零敲砸、零钻孔，且现场张贴 HDB 拆改许可。"
              : domestic
                ? "确认已完成小区物业装修登记备案并核对施工时段，严禁拆改承重墙、剪力墙及半挑阳台配重墙（压梁墙）。"
                : "核对承重墙、剪力墙、梁柱零拆改，物业开工许可与图纸审批齐全。",
            market === "SG"
              ? "確認承重樑柱同防空房零拆改零鑽窿，現場已貼 HDB 許可。"
              : domestic
                ? "確認已完成小區物業裝修備案，嚴禁拆改承重牆與陽台配重牆。"
                : "確認承重牆同樑柱零拆改，物業開工紙齊全。",
            market === "SG"
              ? "構造壁・柱およびHDBシェルターの無加工を確認し、許可書が掲示されていること。"
              : domestic
                ? "管理会社への改装届出完了を確認し、耐力壁・バルコニー配重壁への無断解体がないこと。"
                : "構造耐力壁・柱・梁への無断加工がなく、管理組合の工事届が掲示されていること。",
          ),
        },
        ...(domestic && d.renovationStatus === "resale"
          ? [
              {
                id: "demo_cn_resale",
                critical: true,
                text: tr(
                  "Resale remodel check: strip aged aluminium / undersized 2.5mm² feeder wiring and inspect cast-iron drain stacks before rough-in.",
                  "二手老房专项：全屋老旧铝线/偏细 2.5mm² 强电干线须彻底更换，老旧铸铁排水立管与存水弯同步检修。",
                  "二手舊樓專項：全換老化鋁線與過細 2.5mm² 強電幹線，並檢修鑄鐵排水立管。",
                  "中古改修点検：老朽アルミ線・2.5mm²以下幹線を全面交換し、鋳鉄排水管を点検すること。",
                ),
              },
            ]
          : []),
        {
          id: "demo_protect",
          critical: false,
          text: tr(
            "Check protective boards on entrance door, lift lobby, window tracks, and sealed drain mouths to prevent rubble blockage.",
            "入户门、电梯厅、窗框轨道已贴成品保护膜，全部下水口已用专用盖封堵防建筑垃圾堵塞。",
            "大門、電梯口、窗框已做保護，所有去水口已封好防淤塞。",
            "玄関ドア・共用部・サッシの養生および全排水口のゴミ詰まり防止キャップを確認。",
          ),
        },
        {
          id: "demo_debris",
          critical: false,
          text: tr(
            "Confirm removed masonry is bagged cleanly and hauled off site before MEP marking begins.",
            "拆改垃圾已装袋清运完毕，墙面原空鼓/保温层已按合同铲除到位后再放水电线。",
            "清拆泥頭已裝袋運走，空鼓批盪已剷除。",
            "解体廃材が袋詰め搬出され、下地清掃完了後に設備墨出しへ進むこと。",
          ),
        },
      ],
    },
    {
      phase: "mep_rough_in",
      title: tr("Phase 2 · MEP Rough-In & Pressure Tests", "阶段 2 · 水电暖通隐蔽工程验收", "階段 2 · 水電暖通隱蔽工程驗收", "第2段階・電気・給排水・床暖房 隠蔽検査"),
      daysBeforeMoveIn: 52,
      targetDate: dateFor(52),
      linkedTimelineStep: "order",
      items: [
        {
          id: "mep_pressure",
          critical: true,
          threshold: "0.8 MPa / 30 min (≤ 0.05 MPa drop)",
          text: tr(
            "Hydrostatic pressure test on cold/hot PPR pipes at 0.8 MPa (8 bar) for ≥ 30 min with pressure drop ≤ 0.05 MPa; inspect every welded joint.",
            "冷热水管打压 0.8 MPa（8 公斤）保压 ≥ 30 分钟，压降 ≤ 0.05 MPa，逐个手摸热熔接头无渗漏。",
            "冷熱水喉試壓 0.8 MPa 保壓 ≥ 30 分鐘，壓降 ≤ 0.05 MPa，逐個接口檢查無滲水。",
            "給水・給湯管を 0.8 MPa で30分以上水圧試験し、圧力低下 0.05 MPa 以下および継手漏れなしを確認。",
          ),
        },
        {
          id: "mep_electric_sep",
          critical: true,
          threshold: "≥ 300 mm separation",
          text: tr(
            "Verify dedicated circuits (AC, hob, oven, heater), wire gauges (1.5/2.5/4/6 mm²), neutral wires in smart switch boxes, and ≥ 300 mm power/data separation (or foil-shielded crossings).",
            "核对专线回路（空调/炉灶/烤箱/热水器）、线径规格、智能开关零线及强弱电并行间距 ≥ 300mm（交叉处包锡箔纸）。",
            "核對專線迴路、線徑、智能掣零線及強弱電間距 ≥ 300mm（交叉位包錫紙）。",
            "専用回路・電線サイズ・スマートスイッチ中性線、強電と弱電の離隔 300mm 以上（交差部シールド）を確認。",
          ),
        },
        {
          id: "mep_drain_slope",
          critical: true,
          threshold: "1.5%–2% slope + pour test",
          text: tr(
            "Pour a full bucket of water into every basin, shower, and kitchen drain branch to verify 1.5–2% gravity flow without standing water or leaks.",
            "对每个地漏、洗手盆和厨房排水支管整桶灌水测试，核实 1.5%–2% 排水坡度顺畅无积水、接口无渗水。",
            "逐個去水口倒水測試，確保 1.5%–2% 排水坡度暢順無倒灌。",
            "各排水口へ通水試験を行い、1.5〜2% 勾配で滞留・漏水がないことを確認。",
          ),
        },
        ...(hasHeating
          ? [
              {
                id: "mep_heating_test",
                critical: true,
                threshold: "0.6 MPa / 24h",
                text: tr(
                  "Underfloor heating loops pressurized to 0.6 MPa for ≥ 24h (drop ≤ 0.05 MPa) with manifold flow-meters labelled by room before screeding.",
                  "地暖全回路 0.6 MPa 打压保压 24 小时（压降 ≤ 0.05 MPa），分集水器标注对应房间且带压回填。",
                  "地暖迴路 0.6 MPa 保壓 24 小時（壓降 ≤ 0.05 MPa）並帶壓回填。",
                  "床暖房全ループを 0.6 MPa で24時間耐圧試験（低下 ≤ 0.05 MPa）し、ヘッダーへ部屋名表示すること。",
                ),
              },
            ]
          : []),
        ...(domestic
          ? [
              {
                id: "mep_cn_gb55009_gas",
                critical: true,
                threshold: "GB 55009 gas turn-on compliance",
                text: tr(
                  "Per GB 55009 Gas Code, confirm open-plan kitchen closable sliding-door track and/or interlocked gas leak alarm + shutoff valve power point before closing walls.",
                  "按国家强制规范 GB 55009 核对燃气通气条件：开放式厨房须预留可闭合隔断移门轨道及燃气泄漏联动报警切断阀电源点位。",
                  "按 GB 55009 核對開放式廚房通燃氣條件，預留可閉合趟門軌道與燃氣聯動報警電源。",
                  "GB 55009 に従い、オープンキッチンの閉鎖引戸レールまたはガス漏れ連動遮断弁用電源を事前確保すること。",
                ),
              },
            ]
          : []),
        {
          id: "mep_photos",
          critical: true,
          text: tr(
            "Photograph and video every open wall & ceiling trench with a tape measure before closing — essential to avoid drilling pipes/cables later.",
            "封槽前对全屋墙地面管线拍高清全景视频与带卷尺定位照片，留档防止后期装柜打穿管线。",
            "封坑前影齊全屋水電走線高清相片同影片，留底防日後鑽穿喉管。",
            "壁・床を閉じる前にスケール当てで全配線・配管の写真と動画を記録保管すること。",
          ),
        },
      ],
    },
    {
      phase: "waterproofing",
      title: tr("Phase 3 · Waterproofing & Flood Test", "阶段 3 · 防水涂刷与闭水试验验收", "階段 3 · 防水與試水驗收", "第3段階・防水・湛水試験検査"),
      daysBeforeMoveIn: 45,
      targetDate: dateFor(45),
      linkedTimelineStep: "production",
      items: [
        {
          id: "wp_height",
          critical: true,
          threshold: "1.8 m shower wall / 0.3 m dry wall",
          rooms: wetRoomIds,
          text: tr(
            `Verify 2 cross-brushed waterproofing coats in ${wetNamesEn}: shower walls ≥ 1.8 m high, non-shower wet walls ≥ 0.3 m, reinforced collars around pipes and floor drains.`,
            `核对${wetNamesZh}防水十字交叉刷足两遍：淋浴区墙面 ≥ 1.8m（轻体墙建议满刷），其余墙面上翻 ≥ 0.3m，管根/地漏/门槛加强处理无针孔。`,
            `核對${wetNamesHant}防水十字兩遍：淋浴牆 ≥ 1.8m、其餘上翻 ≥ 0.3m，管根地漏加強無針孔。`,
            `${wetNamesJa}の2回塗り確認：浴室シャワー壁 1.8m 以上・その他 0.3m 立上げ、配管貫通部と入隅の補強確認。`,
          ),
        },
        {
          id: "wp_flood_test",
          critical: true,
          threshold: "24–48h @ 20–30 mm depth",
          rooms: wetRoomIds,
          text: tr(
            "Pond wet-zone floors to 20–30 mm depth for 24–48 hours; inspect downstairs ceiling and adjacent exterior walls for dampness before tiling.",
            "湿区地面蓄水深 20–30 mm 闭水 24–48 小时，确认水位无异常下降并检查楼下顶面及背墙无渗潮后再贴砖。",
            "濕區蓄水 20–30 mm 試水 24–48 小時，檢查樓下天花及背牆無滲濕先准貼磚。",
            "水深 20〜30mm で 24〜48 時間の湛水試験を実施し、下階天井および隣接壁への漏水がないことを確認。",
          ),
        },
      ],
    },
    {
      phase: "tiling",
      title: tr("Phase 4 · Masonry & Tiling Acceptance", "阶段 4 · 瓦工铺贴验收", "階段 4 · 瓦工鋪貼驗收", "第4段階・タイル・左官検査"),
      daysBeforeMoveIn: 35,
      targetDate: dateFor(35),
      linkedTimelineStep: "qc",
      items: [
        {
          id: "tile_hollow",
          critical: true,
          threshold: "≤ 5% single wall tile, 0% corners / floor",
          text: tr(
            "Tap all tiles with a hollowness mallet: zero hollow corners, single wall-tile hollow area ≤ 5%, zero hollow floor tiles in high-traffic paths.",
            "空鼓锤逐块敲检：单块墙砖空鼓面积 ≤ 5% 且四角不得空鼓，地砖中心与通道区零空鼓。",
            "空鼓錘逐塊敲檢：牆磚單塊空鼓 ≤ 5% 且四角唔空鼓，地磚零空鼓。",
            "打診棒で全数検査：角部の浮きゼロ、壁タイル単体浮き5%以下、床タイル主要動線の浮きゼロ。",
          ),
        },
        {
          id: "tile_flat_slope",
          critical: true,
          threshold: "Flatness ≤ 2 mm / 2 m; wet slope ≥ 1%",
          text: tr(
            "Check 2 m straightedge flatness ≤ 2 mm, lippage ≤ 0.5 mm, and wet-zone floor slope ≥ 1% towards the floor drain with a water-pour test.",
            "2 米靠尺测平整度误差 ≤ 2 mm、砖缝高低差 ≤ 0.5 mm；卫生间泼水测试坡度 ≥ 1%，水快速流向地漏不积水。",
            "2 米靠尺平整度 ≤ 2 mm；浴室倒水測試坡度 ≥ 1%，去水快無積水。",
            "2m定規で平坦度 2mm 以内・目違い 0.5mm 以内、水回り床は排水口へ 1% 以上の勾配で水が溜まらないこと。",
          ),
        },
        {
          id: "tile_corners_holes",
          critical: false,
          text: tr(
            "Inspect 45° mitred corners (no chipped glaze), neat circular MEP drill holes covered by faceplates, and clean uniform grout joints.",
            "检查阳角 45° 倒角/海棠角无崩瓷、水电开孔圆整可被面板盖住、美缝/勾缝饱满无气泡脱落。",
            "檢查海棠角無崩邊、水電開孔整齊可被面板蓋住、美縫飽滿。",
            "役物・留め加工の欠けなし、配管・コンセント開口がプレートで隠れる精度、目地仕上の均一性を確認。",
          ),
        },
      ],
    },
    {
      phase: "carpentry",
      title: tr("Phase 5 · Ceiling, Drywall & Carpentry", "阶段 5 · 木工吊顶与柜体验收", "階段 5 · 木工假天花與櫃體驗收", "第5段階・造作・天井・家具検査"),
      daysBeforeMoveIn: 24,
      targetDate: dateFor(24),
      linkedTimelineStep: "warehouse",
      items: [
        {
          id: "carp_ceiling",
          critical: true,
          threshold: "L-cut corners, screw spacing ≤ 200 mm",
          text: tr(
            "Confirm false-ceiling corners use single L-shaped gypsum cuts (anti-crack), rust-proofed drywall screws spaced ≤ 200 mm, and reinforced curtain/AC/projector backing.",
            "吊顶转角采用整板 L 型/7 字型套割防开裂，自攻螺丝间距 ≤ 200mm 且点防锈漆，窗帘盒/投影幕布预埋加固木工板。",
            "假天花轉角整板 L 型防裂、螺絲防鏽、窗簾盒預埋加固。",
            "天井入隅のL字一枚張り（クラック防止）、防錆ビス間隔 200mm 以下、カーテン・下地補強を確認。",
          ),
        },
        {
          id: "carp_cabinets",
          critical: true,
          text: tr(
            "Check wardrobe/kitchen doors for uniform 2–3 mm gaps, soft-close hinge brand matching contract, smooth drawer slides, sealed sink cutout edges, and ENF/E0 board markings.",
            "检查定制柜门缝均匀（2–3mm）、铰链滑轨品牌与合同一致、抽屉顺滑、水槽开孔封锡箔防潮、核对板材环保等级证明。",
            "檢查櫃門縫均勻（2–3mm）、五金品牌對版、星盆開孔防潮及板材環保證明。",
            "扉のチリ均一（2〜3mm）、指定金物・ソフトクローズ動作、シンク開口の防湿処理、環境等級証明を確認。",
          ),
        },
      ],
    },
    {
      phase: "painting",
      title: tr("Phase 6 · Plastering, Putty & Painting", "阶段 6 · 腻子油漆验收", "階段 6 · 批灰油漆驗收", "第6段階・パテ下地・塗装検査"),
      daysBeforeMoveIn: 14,
      targetDate: dateFor(14),
      linkedTimelineStep: "depart",
      items: [
        {
          id: "paint_flatness",
          critical: true,
          threshold: "≤ 3 mm / 2 m (≤ 2 mm grazing-light walls)",
          text: tr(
            "Inspect walls under raking side-light (especially walls with wash lighting or cabinetry): flatness ≤ 3 mm / 2 m, vertical plumb ≤ 3 mm, zero sanding waves or pinholes.",
            "用强光手电贴墙侧照检查（尤其射灯/洗墙灯与定制柜靠墙处）：平整度 ≤ 3mm/2m，阴阳角顺直，无波浪纹、沙眼和流挂。",
            "用側光照射檢查牆身（尤其射燈位及靠櫃牆）：平整度 ≤ 3mm/2m，無波浪紋或流掛。",
            "斜光チェック（間接照明・収納設置壁を重点）：平坦度 3mm/2m 以内、サンダー跡・ピンホール・垂れなし。",
          ),
        },
        {
          id: "paint_coverage",
          critical: false,
          text: tr(
            "Verify 1 primer + 2 topcoat uniform colour coverage, crisp masking lines along ceilings/skirting/frames, and save 0.5–1 L leftover paint per colour for touch-ups.",
            "核对一底两面色泽均匀无透底，天花/踢脚线/门框收边齐整，各颜色留存 0.5–1L 原漆备入住后补漆。",
            "核對一底兩面色澤均勻、收邊齊整，各色留少許原漆備日後補油。",
            "下塗り1回＋上塗り2回の均一発色、見切り線の仕上がりを確認し、補修用塗料を各色保管。",
          ),
        },
      ],
    },
    {
      phase: "handover",
      title: tr("Phase 7 · Final Handover & Retention Release", "阶段 7 · 竣工总验收与留档交房", "階段 7 · 竣工總驗收與留檔交樓", "第7段階・完了検査・引渡し"),
      daysBeforeMoveIn: 5,
      targetDate: dateFor(5),
      linkedTimelineStep: "deliver",
      items: [
        {
          id: "final_mep_live",
          critical: true,
          text: tr(
            "Test every socket with a polarity/RCD tester, press the DB RCCB test button, run all taps/showers/toilets simultaneously to verify pressure & drainage, and test AC cooling + condensate drain.",
            "用相位仪逐个测插座接线并按配电箱漏保测试键跳闸；全屋龙头马桶同时放水测水压与排水；空调制冷试机并查冷凝水畅通。",
            "逐個插座測相位並按漏保測試掣；全屋開水測水壓去水；冷氣試機查去水。",
            "全コンセント極性・漏電ブレーカー作動試験、全水栓同時吐水・排水試験、エアコン試運転とドレン確認。",
          ),
        },
        {
          id: "final_docs",
          critical: true,
          text: tr(
            domestic
              ? "Pass GB 50325-2020 indoor air quality test (1h closed window), collect as-built MEP photo archive and signed warranty card (2 yr general / 5 yr waterproof), and release final retention only after snagging is cleared."
              : "Collect as-built MEP photo/drawing archive, LEW/plumbing certificates (where required), signed warranty card (2 yr general / 5 yr waterproof), and release final retention only after snagging is cleared.",
            domestic
              ? "按 GB 50325-2020 完成闭窗 1 小时室内甲醛/TVOC 检测达标，收齐水电管线实拍留档与书面保修卡（基础 2 年 / 防水 5 年），确认整改清零后再付尾款。"
              : "收齐水电竣工图/管线实拍留档、持牌电工证书（如适用）及书面保修卡（基础 2 年 / 防水 5 年），确认整改清单清零后再结尾款。",
            domestic
              ? "按 GB 50325 完成室內空氣檢測達標，收齊水電留檔與保修卡（基礎 2 年 / 防水 5 年），執漏清零後再付尾數。"
              : "收齊水電竣工留檔、證書同保修卡，確認執漏清零後先付尾款。",
            domestic
              ? "GB 50325 室内空気検査合格を確認し、竣工配管写真と書面保証書（一般2年・防水5年）を受領後に最終残金を支払うこと。"
              : "竣工配管写真・図面、電気工事証明、書面保証書を受領し、是正完了確認後に最終残金を支払うこと。",
          ),
        },
      ],
    },
    {
      phase: "soft_decor",
      title: tr("Phase 8 · Soft Decor, Curtains & Accent Lighting", "阶段 8 · 软装布艺与灯饰验收", "階段 8 · 軟裝布藝與燈飾驗收", "第8段階・ソフト装飾・カーテン・照明検査"),
      daysBeforeMoveIn: 3,
      targetDate: dateFor(3),
      linkedTimelineStep: "arrive",
      items: [
        {
          id: "soft_curtains_tracks",
          critical: true,
          threshold: "1.5–2 cm floor clearance, smooth silent tracks",
          text: tr(
            "Verify curtain tracks/motorized rails glide quietly inside pelmets, hems hover 1.5–2 cm above finished floors, and blackout shading blocks side light bleed in bedrooms.",
            "核对窗帘轨道/电动电机藏入窗帘盒运行顺滑静音，布帘离地 1.5–2 cm 不拖地，卧室遮光帘闭合无明显漏光。",
            "核對窗簾路軌/電動電機藏入窗簾盒運行順滑靜音，布簾離地 1.5–2 cm，睡房遮光無明顯漏光。",
            "カーテンレール・電動モーターの静音動作、床から1.5〜2cmの丈調整、寝室の遮光性を確認。",
          ),
        },
        {
          id: "soft_art_rugs_lamps",
          critical: true,
          text: tr(
            "Check framed wall art and full-length mirrors are anchored away from concealed MEP lines, rugs lie flat with odour-free backing, and floor/table lamps pass live power & dimming tests.",
            "确认挂画与穿衣镜打孔避开留底水电管线且固定牢靠，地毯平铺无异味折痕，落地灯/台灯/氛围灯逐一通电测色温与调光。",
            "確認掛畫與穿衣鏡避開水電管線固定牢靠，地氈平鋪無異味，落地燈/枱燈通電測色溫。",
            "アート・姿見鏡が隠蔽配管を避けて確実に固定され、ラグの無臭・平坦性、スタンド照明の通電調光を確認。",
          ),
        },
        {
          id: "soft_plants_textiles",
          critical: false,
          text: tr(
            "Confirm indoor plants/planters have drip saucers protecting wood floors and cushion covers match swatch colours under evening lighting.",
            "确认室内绿植/花箱配防漏接水托盘保护木地板，布艺抱枕与地垫色差在夜间主灯下核对一致。",
            "確認室內綠植配防漏托盤保護木地板，布藝色差於夜間燈光下核對一致。",
            "観葉植物の受け皿による床保護、夜間照明下でのファブリック色味を確認。",
          ),
        },
      ],
    },
    {
      phase: "furnishing",
      title: tr("Phase 9 · Loose Furniture Delivery & Unboxing QC", "阶段 9 · 家具入场拆箱与安装验收", "階段 9 · 傢俬入場拆箱與安裝驗收", "第9段階・家具搬入・開梱・設置検収"),
      daysBeforeMoveIn: 1,
      targetDate: dateFor(1),
      linkedTimelineStep: "deliver",
      items: [
        {
          id: "furn_carton_unbox_video",
          critical: true,
          text: tr(
            domestic
              ? "Count all cartons against the factory delivery note before signing, note any crushed/wet boxes on the receipt, and record a continuous unboxing video for stone/glass fragile pieces."
              : "Count cartons against the packing list before signing, photograph crushed/wet cartons on the delivery note, and film an uncut unboxing video for every carton.",
            domestic
              ? "签收前按发货清单逐件点数，外箱磕碰/受潮当场拍照并在物流单注明；石材/玻璃等易碎件拆箱全程拍连续视频留证。"
              : "签收前按装箱单点数，外箱压坏/受潮当场拍照注明；每箱拆箱拍连续不剪辑视频作为理赔凭证。",
            domestic
              ? "簽收前按發貨清單點數，外箱破損當場拍照註明；易碎件拆箱拍連續影片留證。"
              : "簽收前按裝箱單點數，外箱壓爛當場影相註明；拆箱拍連續影片留證。",
            domestic
              ? "受領前に出荷明細と箱数を照合し破損を記録、石材・ガラス等の壊れ物は連続開梱動画を撮影すること。"
              : "受領前にパッキングリストと箱数を照合し、全箱を途切れない動画で開梱撮影すること。",
          ),
        },
        {
          id: "furn_dim_hardware_level",
          critical: true,
          threshold: "±5 mm size tolerance, level doors & drawers",
          text: tr(
            domestic
              ? "Measure every piece against the RFQ, verify colour/ENF board markings and soft-close hardware, and confirm installers level all cabinet doors and clear all walkways before leaving."
              : "Measure every piece against the shopping list, verify colour, hardware, fittings & manuals, and test all doors/drawers for smooth alignment before installers leave.",
            domestic
              ? "对着采购/询价单复核尺寸（±5mm）、颜色、五金品牌与 ENF 环保标码，所有柜门/抽屉调平无晃动且通道净距达标再让师傅离开。"
              : "对着采购清单量尺寸、核对颜色与五金配件说明书，门板抽屉调平顺滑无异响再让安装师傅离开。",
            domestic
              ? "對照詢價單核對尺寸、顏色、五金及 ENF 標碼，所有門縫調平穩固後再確認完工。"
              : "對照採購清單核對尺寸、顏色與五金配件，門板抽屜調平順滑後再簽收。",
            domestic
              ? "寸法（±5mm）・色・金物・ENF等級を照合し、扉と引出しの建付け調整完了まで立会確認すること。"
              : "寸法・色・金物・付属品を照合し、扉や引出しの水平調整完了まで確認すること。",
          ),
        },
        {
          id: "furn_electric_cleanup_air",
          critical: true,
          threshold: domestic ? "220V/3C live test + GB 50325 air check" : "Voltage/plug live test + 48h claim window",
          text: tr(
            domestic
              ? "Power-test every 220V/3C appliance/electric desk on site, confirm cartons & wooden crates are cleared to designated bulky-waste areas, and verify GB 50325 ventilation before move-in."
              : "Plug in and test all electrical items on site, report any transit damage within 48 hours, confirm crates are removed, and ventilate board/lacquer pieces 7–14 days before move-in.",
            domestic
              ? "带电家具/220V 3C 家电当场通电测试，确认师傅带走纸箱木架至指定大件垃圾点；软硬装全部就位后通风并按 GB 50325 复测达标入住。"
              : "带电家具与家电在师傅离开前通电测试，破损 48 小时内带视频通知售后/保险，确认清运废木架并通风 7–14 天入住。",
            domestic
              ? "220V/3C 帶電產品當場通電測試，確認師傅清理紙箱木架，並按 GB 50325 通風檢測達標後入伙。"
              : "帶電產品即場通電測試，破損 48 小時內申報，確認清走木架並通風 7–14 日入伙。",
            domestic
              ? "220V/3C 電気製品を現地通電テストし、梱包材・木枠を搬出後、GB 50325 基準の換気確認をして入居すること。"
              : "電気製品を現地通電テストし、破損は48時間以内に申告、木枠撤去と7〜14日の換気後に引渡すこと。",
          ),
        },
      ],
    },
  ];
}
