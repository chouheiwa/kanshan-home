// 验货清单（简体中文，发给工厂 / 第三方验货员）和到货验收清单（业主的语言）。按方案里的商品生成，纯规则。
import { findItem } from "./catalog";
import { findMarket } from "./markets";
import { bedFits, nearestBed } from "./rules";
import { buildRfqs } from "./rfq";
import type { Design, Lang } from "./types";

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

/** 发给工厂的「大货前索要面料 / 木皮色卡小样」模板（简体中文，微信直接粘贴）：几十块空运小样，避免整屋色差翻车。 */
export function swatchRequest(d: Design): { rfqNo: string; factory: string; text: string }[] {
  const m = findMarket(d.market)!;
  return buildRfqs(d).map((r) => {
    const items = r.lines.map((l) => `- ${l.nameCN}（${l.item.id}，材质：${l.item.material}）`).join("\n");
    const text = [
      `你好，关于询价单 ${r.no}，大货正式下单前想先确认颜色和质感，请帮寄一份小样（面料色卡 / 木皮样板 / 皮革小片）到${m.name["zh-Hans"]}，快递费我来付：`,
      items,
      `1. 每块小样背面请标明对应款号与颜色编号；`,
      `2. 如含板材或烤漆件，请一并说明环保等级（E0 / ENF）和检测报告；`,
      `收到小样确认颜色无误后我们立即签单付定金。谢谢！`,
    ].join("\n");
    return { rfqNo: r.no, factory: r.factory, text };
  });
}

/** 发给工厂的「发货前照片确认」模板（简体中文，微信直接粘贴）：业主不用飞佛山，照片核对后再付尾款。 */
export function photoRequest(d: Design): { rfqNo: string; factory: string; text: string }[] {
  const m = findMarket(d.market)!;
  return buildRfqs(d).map((r) => {
    const lines = r.lines.map((l) => `- ${l.nameCN} ×${l.qty}（${l.item.id}）`).join("\n");
    const electric = r.lines.some((l) => l.item.electric);
    const wood = r.lines.some((l) => /oak|walnut|pine|beech|ash|wood/i.test(l.item.material));
    let n = 3;
    const extra: string[] = [];
    if (electric) extra.push(`${n++}. 带电产品：铭牌照片（电压 ${m.voltage}、插头 ${m.plug}）+ 通电测试视频，随货附 ${m.electricCert} 认证文件；`);
    if (wood) extra.push(`${n++}. 实木件：含水率仪测 3 个点的读数照片（要求 10%–12%）；`);
    extra.push(`${n++}. 包装照：五层瓦楞纸箱 + 护角，外箱唛头（订单号 + 箱号）；木架 / 托盘的 ISPM-15 标识；`);
    extra.push(`${n}. 装箱单照片。`);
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
  return buildRfqs(d).map((r) => ({
    rfqNo: r.no,
    factory: r.factory,
    items: r.lines.map((l) => {
      const it = l.item;
      const checks: string[] = [];
      if (/oak|walnut|pine|beech|ash|wood/i.test(it.material)) checks.push(`实木含水率用含水率仪测 3 个点，要求 10%–12%${m.humid ? "（目的地湿热，偏高容易发霉、偏低到货后会吸湿变形）" : ""}。`);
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
      if (it.electric) checks.push(`通电测试；铭牌电压写 ${m.voltage}、插头为 ${m.plug}；随货附 ${m.electricCert} 认证文件。`);
      if (/marble|sintered stone|glass/i.test(it.material)) checks.push("易碎件：单独木架包装，四角加固，拍打包过程照片。");
      if (/rattan|bamboo|jute|paper cord/i.test(it.material)) checks.push("天然纤维：无霉点、虫眼；附熏蒸或热处理证明。");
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

/** 到货验收清单：按件数估算箱数（拆装件约 2 箱，其他 1 箱） */
export function arrivalChecklist(d: Design, lang: Lang): string[] {
  const boxes = d.placements.reduce((s, p) => s + (["bed", "wardrobe", "desk", "table", "shelf"].includes(findItem(p.itemId)?.shape ?? "") ? 2 : 1), 0);
  return ARRIVAL[lang](d.placements.length, boxes);
}
