// 分享文章：把方案写成一篇「海外配家实录」，可以发到知乎 / 小红书，引用知乎过来人原话并附链接。
// 模板生成，数字全部来自预算和检查结果；示意数据会在文末注明。
import { findItem } from "./catalog";
import { designFloorplan } from "./floorplan";
import { findMarket } from "./markets";
import { report } from "./budget";
import { buildTimeline } from "./timeline";
import { fmtDims, fmtVolume, unitsOf } from "./units";
import type { Design } from "./types";

export function shareArticle(d: Design, lang: "zh-Hans" | "en"): { title: string; body: string } {
  const fp = designFloorplan(d);
  const m = findMarket(d.market)!;
  const { budget: b, compliance } = report(d);
  const units = unitsOf(d);
  const tl = buildTimeline(b, d.moveIn);
  const money = (local: number) => `${m.currency} ${Math.round(local).toLocaleString("en")}`;
  const fromCny = (cny: number) => money(cny * m.perCny);
  const counts = new Map<string, number>();
  for (const p of d.placements) counts.set(p.itemId, (counts.get(p.itemId) ?? 0) + 1);
  const items = [...counts].map(([id, n]) => ({ it: findItem(id)!, n })).filter((x) => x.it);
  const cities = [...new Set(items.map((x) => x.it.city))];
  const zh = lang === "zh-Hans";
  const name = fp.name[zh ? "zh-Hans" : "en"];
  const tips = compliance.filter((c) => c.level !== "info").slice(0, 5).map((c) => c.message[zh ? "zh-Hans" : "en"]);
  const notes = d.notes.slice(0, 4);
  if (zh) {
    // 户型名本身带地名（「新加坡组屋四房式」）时不再重复
    const title = `${name.startsWith(m.name["zh-Hans"]) ? "" : m.name["zh-Hans"]}${name}：从大湾区工厂配齐 ${d.placements.length} 件家具，到岸约 ${money(b.totalLocal)}${b.savingPct > 0 ? `，比本地零售省约 ${b.savingPct}%` : ""}`;
    const body = [
      `# ${title}`,
      "",
      `新家在${m.name["zh-Hans"]}，户型是${name}。家具全部从${cities.join("、")}的工厂直接订，用「看山家装」排方案、算到岸价、出询价单。`,
      "",
      "## 清单",
      ...items.map(({ it, n }) => `- ${it.name["zh-Hans"]} × ${n}（${it.city}，${fmtDims([it.w, it.d], units)}）`),
      "",
      "## 到岸价怎么算",
      `- 家具出厂价：${fromCny(b.goodsCny)}`,
      `- 国内拖车 + 出口报关：${fromCny(b.originCny)}`,
      `- 海运（${b.freightMode === "LCL" ? "拼箱" : "整柜"}，约 ${fmtVolume(b.cbm, units)}）：${fromCny(b.shippingCny)}`,
      `- 保险 + 关税 + 销售税：${fromCny(b.insuranceCny + b.dutyCny + b.taxCny)}`,
      ...(b.assemblyCny ? [`- 上门安装：${fromCny(b.assemblyCny)}`] : []),
      `- 合计约 ${money(b.totalLocal)}（区间 ${money(b.lowLocal)}–${money(b.highLocal)}）`,
      `- 本地中端零售同类约 ${money(b.retailLowLocal)}–${money(b.retailHighLocal)}${b.savingPct > 0 ? `，估计省 ${b.savingPct}%` : ""}`,
      "",
      "## 时间线",
      `从发询价到入住约 ${tl.totalDays} 天：生产最长 ${b.leadDays} 天，船期 ${b.shipDays} 天，清关 ${m.clearDays} 天。${tl.fromMoveIn ? `计划 ${tl.moveIn} 入住，最晚 ${tl.latestRfq} 发询价。` : ""}`,
      "",
      ...(tips.length ? ["## 下单前踩坑提醒", ...tips.map((x) => `- ${x}`), ""] : []),
      ...(notes.length ? ["## 知乎上的过来人经验", ...notes.flatMap((n) => [`> ${n.quote}`, `> —— @${n.author}（${n.url}）`, ""])] : []),
      "---",
      "目录、工厂、价格、运费、关税为示意数据，实际以工厂报价和货代报价为准。",
    ].join("\n");
    return { title, body };
  }
  const title = `Furnishing a ${name}${name.includes(m.name.en) ? "" : ` in ${m.name.en}`} from Greater Bay Area factories: ${d.placements.length} pieces, about ${money(b.totalLocal)} landed${b.savingPct > 0 ? ` (~${b.savingPct}% under local retail)` : ""}`;
  const body = [
    `# ${title}`,
    "",
    `Our new home is a ${name} in ${m.name.en}. Everything is ordered directly from factories in ${cities.join(", ")}, planned with Kanshan Home: layout, landed cost and RFQs.`,
    "",
    "## The list",
    ...items.map(({ it, n }) => `- ${it.name.en} × ${n} (${it.city}, ${fmtDims([it.w, it.d], units)})`),
    "",
    "## Landed cost",
    `- Furniture ex-factory: ${fromCny(b.goodsCny)}`,
    `- Trucking + export customs: ${fromCny(b.originCny)}`,
    `- Sea freight (${b.freightMode === "LCL" ? "shared container" : "own container"}, ~${fmtVolume(b.cbm, units)}): ${fromCny(b.shippingCny)}`,
    `- Insurance + duty + sales tax: ${fromCny(b.insuranceCny + b.dutyCny + b.taxCny)}`,
    ...(b.assemblyCny ? [`- Assembly at home: ${fromCny(b.assemblyCny)}`] : []),
    `- Total about ${money(b.totalLocal)} (range ${money(b.lowLocal)}–${money(b.highLocal)})`,
    `- Similar pieces at local mid-range retailers: ${money(b.retailLowLocal)}–${money(b.retailHighLocal)}`,
    "",
    "## Timeline",
    `About ${tl.totalDays} days from RFQ to move-in: production up to ${b.leadDays} days, sea freight ${b.shipDays} days, customs ${m.clearDays} days.`,
    "",
    ...(tips.length ? ["## Checks before ordering", ...tips.map((x) => `- ${x}`), ""] : []),
    ...(notes.length ? ["## First-hand experience from Zhihu", ...notes.flatMap((n) => [`> ${n.quote}`, `> — @${n.author} (${n.url})`, ""])] : []),
    "---",
    "Catalog, factories, prices, freight and duty are sample data; real numbers come from factory and forwarder quotes.",
  ].join("\n");
  return { title, body };
}
