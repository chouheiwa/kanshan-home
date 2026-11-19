// 落单前检查的规则库（确定性规则，不靠模型）：床垫尺寸标准、气候、天然纤维检疫、易碎件、当地房屋限制。
// 电器合规和送货入屋在 budget.ts。每条规则独立，返回 ComplianceIssue；规则内容是示意，正式使用前须按当地规定核实。
import { findItem } from "./catalog";
import { findMarket } from "./markets";
import { checkHousehold } from "./household";
import { fmtCm, unitsOf } from "./units";
import type { CatalogItem, ComplianceIssue, Household, ImportedFloorplan, Market, Placement, Units } from "./types";

type Ctx = { placements: Placement[]; market: string; floorplanId?: string; importedFloorplan?: ImportedFloorplan; awaitingFloorplan?: true; units?: Units; household?: Household };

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

export function checkRules(ctx: Ctx): ComplianceIssue[] {
  const m = findMarket(ctx.market);
  if (!m) return [];
  return [...bedSize(ctx, m), ...climate(ctx, m), ...fiber(ctx, m), ...fragile(ctx), ...local(ctx, m), ...checkHousehold({ ...ctx, units: unitsOf(ctx) })];
}

/** 询价单里要写给工厂的定制要求（简体中文） */
export function factoryRequirements(items: CatalogItem[], m: Market): string[] {
  const out: string[] = [];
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
