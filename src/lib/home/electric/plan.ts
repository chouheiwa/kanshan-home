// 电路设计入口：点位 → 分回路 → 走线 → 检查 → 材料汇总。前后端共用，纯计算，不靠模型。
import { pointInPolygon } from "../layout";
import type { CatalogItem, ElectricSettings, Floorplan, I18n, Placement, UtilityPoint } from "../types";
import { groupCircuits, sizeCircuit, type Sizing } from "./circuits";
import { electricPoints, type ElecPoint } from "./fixtures";
import { CLASS_LABEL, DEVICE_LABEL, tr, type CircuitClass } from "./labels";
import { buildNetwork, routeTree, type P3 } from "./routing";
import { DROP_LIMIT, SIMULTANEITY, marketVoltage, resolveElectric, type ResolvedElectric } from "./settings";
import { dist, project, toSegment, wallIndex } from "./walls";

export type Circuit = Sizing & {
  id: string;
  cls: CircuitClass;
  points: string[];
  rooms: string[];
  lengthM: number; // 线管长度（一管一回路）
  farthestM: number; // 配电箱到最远点位的走线长度
  bends: number;
  junctions: number;
  unreached: string[];
  segments: { a: P3; b: P3 }[];
};
export type ElecIssue = { level: "info" | "warn" | "risk"; code: string; message: I18n; circuitId?: string; pointId?: string };
export type ElectricalPlan = {
  settings: ResolvedElectric;
  voltage: number;
  panel?: ElecPoint;
  points: ElecPoint[];
  circuits: Circuit[];
  issues: ElecIssue[];
  totals: { circuits: number; demandA: number; conduitM: number; cableM: Record<string, number>; boxes: number; junctions: number; neutralSwitches: number; dataPoints: number };
};

export type PlanInput = {
  fp: Floorplan;
  placements: Placement[];
  utilityPoints?: UtilityPoint[];
  settings?: ElectricSettings;
  market: string;
  lookup: (id: string) => CatalogItem | undefined;
};

const r1 = (n: number) => Math.round(n * 10) / 10;

export function electricalPlan(input: PlanInput): ElectricalPlan {
  const { fp, placements, market, lookup } = input;
  const s = resolveElectric(input.settings, fp, market);
  const voltage = marketVoltage(market);
  const idx = wallIndex(fp);
  const { points, skipped, shower } = electricPoints(fp, placements, lookup, s, idx);
  const issues: ElecIssue[] = [];
  const roomName = (id: string) => fp.rooms.find((r) => r.id === id)?.name ?? tr(id, id, id, id);

  // 配电箱：用户标的点，吸附到所在房间最近的墙上，离地 1.6m
  const marked = input.utilityPoints?.find((p) => p.kind === "panel");
  const panelRoom = marked && fp.rooms.find((r) => pointInPolygon(marked, r.polygon));
  const panelWall = panelRoom && [...(idx.byRoom.get(panelRoom.id) ?? [])].sort((a, b) => toSegment(a, marked!) - toSegment(b, marked!))[0];
  const panel: ElecPoint | undefined = panelWall && marked ? (() => {
    const at = Math.max(0.15, Math.min(panelWall.len - 0.15, project(panelWall, marked).s));
    return {
      id: "panel", device: "panel", cls: "lighting", roomId: panelRoom!.id, mount: "wall", wall: panelWall.index, s: at, h: 1.6, loadW: 0,
      at: { x: panelWall.a.x + panelWall.u.x * at, z: panelWall.a.z + panelWall.u.z * at },
      reason: tr("Existing electrical panel (marked by you)", "现有配电箱（你标的位置）", "現有配電箱（你標嘅位置）", "既存の分電盤（指定位置）"),
    };
  })() : undefined;
  if (!panel) issues.push({ level: "warn", code: "no_panel", message: tr(
    "Mark the existing electrical panel in Water & electrical to route the circuits. Points and circuits below are a draft without routes.",
    "在「水电走线」里标出现有配电箱后才能走线。下面的点位和回路先按草案列出，没有走线。",
    "喺「水電走線」標出現有配電箱先可以走線。下面嘅點位同回路暫時係草案，未有走線。",
    "「給排水・電気」で既存の分電盤を指定すると配線ルートを作成します。以下は経路なしの案です。",
  ) });
  if (panel && panel.roomId === s.shelterRoomId) issues.push({ level: "risk", code: "panel_in_shelter", message: tr(
    "The panel is marked inside the household shelter, where no routing is allowed. Check the panel position.",
    "配电箱标在防空房里，防空房不能走线。请核对配电箱位置。",
    "配電箱標咗喺防空房入面，防空房唔可以走線。請核對配電箱位置。",
    "分電盤がシェルター内に指定されています。シェルター内は配線できないため、位置を確認してください。",
  ) });

  // 回路：房间按离配电箱从近到远
  const origin = panel?.at ?? fp.rooms[0]?.polygon[0];
  const roomOrder = [...fp.rooms].sort((a, b) => {
    const da = Math.min(...a.polygon.map((p) => dist(p, origin ?? p)));
    const db = Math.min(...b.polygon.map((p) => dist(p, origin ?? p)));
    return da - db;
  }).map((r) => r.id);
  const drafts = groupCircuits(points.filter((p) => p.cls !== "data"), roomOrder);
  const net = panel ? buildNetwork(fp, idx, points, { H: s.ceilingH, install: s.install, shelter: s.shelterRoomId, panel }) : null;

  const circuits: Circuit[] = drafts.map((draft, i) => {
    const id = `C${i + 1}`;
    for (const p of draft.points) p.circuitId = id;
    const loadW = draft.points.reduce((sum, p) => sum + p.loadW, 0);
    const base = { id, cls: draft.cls, points: draft.points.map((p) => p.id), rooms: [...new Set(draft.points.map((p) => p.roomId))] };
    if (!net || !panel) return { ...base, ...sizeCircuit(draft.cls, loadW, voltage, 0), lengthM: 0, farthestM: 0, bends: 0, junctions: 0, unreached: base.points, segments: [] };
    const root = net.deviceNode.get(panel.id)!;
    const terms = draft.points.map((p) => net.deviceNode.get(p.id)).filter((n): n is number => n !== undefined);
    const tree = routeTree(net, root, terms);
    const reachedIds = new Set([...tree.reached].map((n) => net.nodes[n].device));
    return {
      ...base,
      ...sizeCircuit(draft.cls, loadW, voltage, tree.farthestM),
      lengthM: r1(tree.lengthM), farthestM: r1(tree.farthestM), bends: tree.bends, junctions: tree.junctions,
      unreached: draft.points.filter((p) => !reachedIds.has(p.id)).map((p) => p.id),
      segments: tree.edges.map(([a, b]) => ({ a: net.nodes[a].p, b: net.nodes[b].p })),
    };
  });

  // ---------- 检查 ----------
  const label = (c: Circuit) => CLASS_LABEL[c.cls];
  for (const c of circuits) {
    if (panel && c.unreached.length) issues.push({ level: "warn", code: "unreached", circuitId: c.id, message: tr(
      `${c.id} ${label(c).en}: ${c.unreached.length} point(s) have no route. Check the doors and structural wall clues around them.`,
      `${c.id} ${label(c)["zh-Hans"]}：${c.unreached.length} 个点位找不到走线，请核对附近的门位和承重墙线索。`,
      `${c.id} ${label(c)["zh-Hant"]}：${c.unreached.length} 個點位搵唔到走線，請核對附近嘅門位同承重牆線索。`,
      `${c.id} ${label(c).ja}：${c.unreached.length} 点の経路がありません。周囲のドアと構造壁の手がかりを確認してください。`,
    ) });
    if (c.cableMm2 !== c.baseCableMm2) issues.push({ level: "info", code: "upsized", circuitId: c.id, message: tr(
      `${c.id} ${label(c).en}: cable upsized from ${c.baseCableMm2} to ${c.cableMm2} mm² to keep the voltage drop under ${DROP_LIMIT * 100}%.`,
      `${c.id} ${label(c)["zh-Hans"]}：线径从 ${c.baseCableMm2} 加粗到 ${c.cableMm2} mm²，电压降控制在 ${DROP_LIMIT * 100}% 以内。`,
      `${c.id} ${label(c)["zh-Hant"]}：線徑由 ${c.baseCableMm2} 加粗到 ${c.cableMm2} mm²，電壓降控制喺 ${DROP_LIMIT * 100}% 以內。`,
      `${c.id} ${label(c).ja}：電圧降を${DROP_LIMIT * 100}%以内に抑えるため、${c.baseCableMm2} → ${c.cableMm2} mm² に太くしました。`,
    ) });
    if (c.dropPct > DROP_LIMIT * 100) issues.push({ level: "warn", code: "drop", circuitId: c.id, message: tr(
      `${c.id} ${label(c).en}: voltage drop ${c.dropPct}% is still over ${DROP_LIMIT * 100}% at ${c.cableMm2} mm². Move the panel closer or split the circuit.`,
      `${c.id} ${label(c)["zh-Hans"]}：用 ${c.cableMm2} mm² 电压降仍有 ${c.dropPct}%，超过 ${DROP_LIMIT * 100}%。考虑拆分回路或加分箱。`,
      `${c.id} ${label(c)["zh-Hant"]}：用 ${c.cableMm2} mm² 電壓降仍有 ${c.dropPct}%，超過 ${DROP_LIMIT * 100}%。考慮拆分迴路或者加分箱。`,
      `${c.id} ${label(c).ja}：${c.cableMm2} mm² でも電圧降が ${c.dropPct}% で ${DROP_LIMIT * 100}% を超えます。回路の分割や分電盤の追加を検討してください。`,
    ) });
  }
  const demandA = r1(circuits.reduce((sum, c) => sum + c.designA, 0) * SIMULTANEITY);
  if (s.panelWays !== undefined && circuits.length > s.panelWays) issues.push({ level: "warn", code: "ways", message: tr(
    `${circuits.length} circuits need ${circuits.length} breaker ways, but the panel has ${s.panelWays} spare. Plan a larger board or a sub-board.`,
    `${circuits.length} 个回路需要 ${circuits.length} 个开关位，配电箱只空出 ${s.panelWays} 个。需要换大一号的配电箱或加分箱。`,
    `${circuits.length} 個迴路要 ${circuits.length} 個掣位，配電箱得 ${s.panelWays} 個空位。要換大啲嘅配電箱或者加分箱。`,
    `${circuits.length} 回路にブレーカー ${circuits.length} 個が必要ですが、分電盤の空きは ${s.panelWays} 個です。大きい分電盤か子盤を検討してください。`,
  ) });
  if (s.mainA !== undefined) issues.push(demandA > s.mainA
    ? { level: "warn", code: "main", message: tr(
      `Estimated demand ${demandA} A is over the ${s.mainA} A main switch (sum of circuit currents × ${SIMULTANEITY}). Ask a licensed electrician about the supply capacity.`,
      `估算总需求 ${demandA} A，超过总开关 ${s.mainA} A（各回路设计电流之和 × ${SIMULTANEITY}）。请持牌电工核实入户容量。`,
      `估算總需求 ${demandA} A，超過總掣 ${s.mainA} A（各迴路設計電流之和 × ${SIMULTANEITY}）。請持牌電工核實入戶容量。`,
      `推定需要電流 ${demandA} A が主幹 ${s.mainA} A を超えます（各回路の設計電流の合計 × ${SIMULTANEITY}）。契約容量を電気工事士に確認してください。`,
    ) }
    : { level: "info", code: "main", message: tr(
      `Estimated demand ${demandA} A is within the ${s.mainA} A main switch.`,
      `估算总需求 ${demandA} A，在总开关 ${s.mainA} A 以内。`,
      `估算總需求 ${demandA} A，喺總掣 ${s.mainA} A 以內。`,
      `推定需要電流 ${demandA} A は主幹 ${s.mainA} A 以内です。`,
    ) });
  const neutralSwitches = points.filter((p) => p.neutral).length;
  if (neutralSwitches) issues.push({ level: "info", code: "neutral", message: tr(
    `${neutralSwitches} switch boxes get a neutral wire and deep boxes, so smart switches can be fitted later without re-chasing walls.`,
    `${neutralSwitches} 个开关盒带零线、用深盒，以后装智能开关不用重新开槽。`,
    `${neutralSwitches} 個掣盒有零線、用深盒，日後裝智能掣唔使再開坑。`,
    `スイッチボックス ${neutralSwitches} 箇所に中性線を通し深型ボックスにします。後からスマートスイッチを付けても壁を開け直す必要がありません。`,
  ) });
  if (s.shelterRoomId) issues.push({ level: "info", code: "shelter", message: tr(
    `${roomName(s.shelterRoomId).en} is the household shelter: no drilling, routing or new points inside it.`,
    `${roomName(s.shelterRoomId)["zh-Hans"]}是防空房：不钻孔、不走线、不新增点位。`,
    `${roomName(s.shelterRoomId)["zh-Hant"]}係防空房：唔鑽窿、唔走線、唔加點位。`,
    `${roomName(s.shelterRoomId).ja}はシェルターです。穴あけ・配線・新しい器具の追加はしません。`,
  ) });
  if (shower.length) issues.push({ level: "info", code: "shower", message: tr(
    "Shower positions are not marked, so the end of each bathroom farthest from the door is treated as the shower, with no low points there.",
    "淋浴位置没有标注：按每个浴室离门最远的一端假定，那一带不放低位点。",
    "淋浴位置未有標註：按每個浴室離門最遠嗰邊假定，嗰度唔放低位點。",
    "シャワー位置が未指定のため、各浴室のドアから最も遠い側をシャワーとみなし、低い位置に器具を置いていません。",
  ) });
  for (const sk of skipped) issues.push({ level: "info", code: "skipped", message: tr(
    `${DEVICE_LABEL[sk.device].en} in ${roomName(sk.roomId).en}: no free wall space found; place it on site.`,
    `${roomName(sk.roomId)["zh-Hans"]}的${DEVICE_LABEL[sk.device]["zh-Hans"]}：墙上找不到空位，请现场定位。`,
    `${roomName(sk.roomId)["zh-Hant"]}嘅${DEVICE_LABEL[sk.device]["zh-Hant"]}：牆上搵唔到空位，請現場定位。`,
    `${roomName(sk.roomId).ja}の${DEVICE_LABEL[sk.device].ja}：壁に空きがないため現場で位置を決めてください。`,
  ) });
  const dataPoints = points.filter((p) => p.cls === "data").length;
  if (dataPoints) issues.push({ level: "info", code: "data", message: tr(
    `${dataPoints} network points are placed; network cabling from the fibre point is routed in phase 2.`,
    `已定位 ${dataPoints} 个网口；从光纤入户点出发的网线走线在第 2 阶段做。`,
    `已定位 ${dataPoints} 個網絡插座；由光纖入戶點出發嘅網線走線喺第 2 階段做。`,
    `LANコンセント ${dataPoints} 箇所を配置しました。光回線の引込点からの配線は第2段階で行います。`,
  ) });

  // ---------- 材料：一管一回路；电线按火、零、地三根算 ----------
  const cableM: Record<string, number> = {};
  for (const c of circuits) cableM[String(c.cableMm2)] = r1((cableM[String(c.cableMm2)] ?? 0) + c.lengthM * 3);
  return {
    settings: s, voltage, panel, points, circuits, issues,
    totals: {
      circuits: circuits.length,
      demandA,
      conduitM: r1(circuits.reduce((sum, c) => sum + c.lengthM, 0)),
      cableM,
      boxes: points.filter((p) => p.mount === "wall").length,
      junctions: circuits.reduce((sum, c) => sum + c.junctions, 0),
      neutralSwitches,
      dataPoints,
    },
  };
}
