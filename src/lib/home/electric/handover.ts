// Item #160: Worker Wall-Printable《分房间水电点位高度交底表》(Room-by-Room MEP Height Handover Sheet)
// Pure deterministic builder for UI preview, standalone print view, ExportView & CSV download.
import type { MepFurnitureConflict } from "../mep/conflicts";
import { PLUMB_KIND_LABEL, PLUMB_SYSTEM_LABEL } from "../plumbing/labels";
import type { PlumbingPlan } from "../plumbing/plan";
import type { Floorplan, I18n, Lang, Pt, Room } from "../types";
import { CLASS_LABEL, DEVICE_LABEL, tr } from "./labels";
import { MANUAL_POINT_SPECS } from "./manualTypes";
import type { ElectricalPlan } from "./plan";
import { wallAt, wallIndex } from "./walls";

export type HandoverPointRow = {
  code: string;
  pointId: string;
  source: "auto" | "manual";
  overridden: boolean;
  trade: "electric" | "data" | "plumbing" | "gas";
  roomId: string;
  roomName: I18n;
  label: string;
  spec: string;
  circuitOrSystem: string;
  heightMm: number;
  wallLabel: string;
  offsetCm: number;
  controlLink: string;
  constructionNote: string;
  hasConflict: boolean;
  at: Pt;
  h: number;
};

export type HandoverRoomGroup = {
  roomId: string;
  roomName: I18n;
  roomKind: Room["kind"];
  areaM2: number;
  rows: HandoverPointRow[];
};

export type MepHandoverSheet = {
  generatedDate: string;
  standardCode: string;
  rooms: HandoverRoomGroup[];
  rows: HandoverPointRow[];
  summary: {
    totalPoints: number;
    electricPoints: number;
    plumbingGasPoints: number;
    manualPoints: number;
    overriddenPoints: number;
    multiWayGroups: number;
    conflictCount: number;
  };
  csv: string;
};

const ROOM_PREFIX: Record<string, string> = {
  living: "L",
  dining: "D",
  kitchen: "K",
  bedroom: "B",
  bathroom: "W",
  balcony: "Y",
  study: "S",
  laundry: "LA",
  genkan: "E",
};

const ROOM_ORDER: Record<string, number> = {
  genkan: 0,
  living: 1,
  dining: 2,
  kitchen: 3,
  bedroom: 4,
  study: 5,
  bathroom: 6,
  balcony: 7,
  laundry: 8,
};

function elecDeviceSpec(device: string, loadW: number, neutral: boolean | undefined, lang: Lang): string {
  const isEn = lang === "en";
  switch (device) {
    case "switch":
      return neutral
        ? isEn ? "86 deep box + neutral" : "86深底盒 + 预留零线"
        : isEn ? "86 switch box" : "86常规开关底盒";
    case "socket":
      return isEn ? "10A 5-hole socket" : "10A 五孔插座";
    case "counter":
      return isEn ? "10A switched splash socket" : "10A 带开关防溅插座";
    case "tv":
      return isEn ? "Media socket group + 50mm conduit" : "电视插座组 + 50管穿线预埋";
    case "ac":
      return isEn ? "16A dedicated AC / 4mm²" : "16A 空调专线 (4mm²)";
    case "hob":
      return isEn ? "32A/4mm²–6mm² dedicated hob" : "电磁炉专线 (4–6mm²)";
    case "oven":
      return isEn ? "16A 4mm² dedicated oven" : "16A 蒸烤箱专线 (4mm²)";
    case "dishwasher":
      return isEn ? "10A/16A offset in sink cab" : "10A/16A 偏置水槽柜内";
    case "fridge":
      return isEn ? "10A independent (recessed/side)" : "10A 独立回路（内凹/侧面）";
    case "smart_toilet":
      return isEn ? "10A IP44 splash-box" : "10A IP44 防溅盒插座";
    case "flue_valve":
      return isEn ? "Ø160/180 flue check valve" : "Ø160/180 公共烟道止逆阀";
    case "gas_valve":
      return isEn ? "220V + DN15 gas valve (GB 55009)" : "220V + DN15 燃气球阀";
    case "robot_dock":
      return isEn ? "220V 10A + Cold + DN50 drain" : "220V电源 + 4分进水 + DN50排水";
    case "data":
      return isEn ? "Cat6 RJ45 (≥300mm from power)" : "六类网口 (距强电≥300mm)";
    case "ap":
      return isEn ? "Ceiling PoE AP (Cat6)" : "吸顶 PoE AP (六类网线)";
    case "light":
      return isEn ? `Ceiling light (${loadW}W)` : `顶灯出线口 (${loadW}W)`;
    case "fan":
      return isEn ? "Bathroom exhaust fan" : "卫生间排气扇 / 浴霸专线";
    case "water_heater":
      return isEn ? `Water heater (${loadW}W)` : `热水器专线 (${loadW}W)`;
    case "curtain":
      return isEn ? "Motorized curtain 10A in box" : "窗帘盒内侧 10A 插座";
    case "pet_litter_socket":
      return isEn ? "10A IP44 splash socket + anti-chew duct" : "10A 五孔 IP44 防溅插座 + 防咬线槽";
    case "pet_feed_socket":
      return isEn ? "10A splash socket + anti-chew sheath" : "10A 带安全门防溅插座 + 防咬护套";
    case "pet_dryer_socket":
      return isEn ? "10A 5-hole pet dryer/purifier socket (1200W)" : "10A 五孔防毛絮安全门插座 (1200W)";
    default:
      return loadW > 0 ? `${loadW}W` : isEn ? "Standard 86 box" : "国标 86 底盒";
  }
}

function elecConstructionNote(device: string, customNote: string | undefined, lang: Lang): string {
  if (customNote) return customNote;
  const isEn = lang === "en";
  switch (device) {
    case "fridge":
      return isEn
        ? "Zero-built-in: keep plug off dead-center back panel; use side cabinet or recessed box."
        : "零嵌冰箱严禁插座凸出藏正后方，改侧面/相邻柜或内凹盒，核验≥90°开门净空";
    case "dishwasher":
      return isEn
        ? "Offset power & water into adjacent sink cabinet; never behind dishwasher body."
        : "电源与上下水必须偏置在相邻水槽柜体，严禁留机身正背后死角";
    case "oven":
      return isEn
        ? "Offset 16A socket into adjacent cabinet or upper bay for 600mm flush depth."
        : "16A 大插头偏置相邻柜或上方格，避免机身被插头顶出";
    case "robot_dock":
      return isEn
        ? "Reserve ≥450×500mm floor bay with 220V + cold valve + DN50 low drain."
        : "预留220V+4分进水+DN50排水三件套，柜底留≥450×500×550mm净空";
    case "smart_toilet":
      return isEn
        ? "Install IP44 splash cover clear of shower direct spray (300mm off toilet center)."
        : "装防溅盒避开淋浴直喷，距马桶中心约300mm";
    case "flue_valve":
      return isEn
        ? "Mount at 2350mm clear of ceiling keel; seal tightly after tiling."
        : "吊顶龙骨上方留位，贴砖后装止逆阀打胶密封防倒烟";
    case "gas_valve":
      return isEn
        ? "GB 55009: exterior forced-exhaust flue + ≥300×300mm gas-meter access hatch."
        : "GB 55009 强排烟道直通室外，严禁封死燃气表检修口";
    case "data":
      return isEn
        ? "Keep ≥300mm parallel clearance from power conduits; wrap crossings in aluminum foil."
        : "与强电并行间距≥300mm，交叉处包300mm锡箔纸屏蔽";
    case "tv":
      return isEn
        ? "Embed Ø50 PVC wall sleeve between TV (1100mm) and console (400mm) to hide cables."
        : "墙内预埋50管连通电视背后与电视柜，隐藏电源/HDMI线";
    case "pet_litter_socket":
      return isEn
        ? "Auto litter box dedicated point: H=350mm, IP44 splash cover + concealed chew-proof cable duct."
        : "自动猫砂盆防溅插座 · 距地 350mm · 配 IP44 防溅盒并走隐蔽防咬线槽，防尿液飞溅与啃咬";
    case "pet_feed_socket":
      return isEn
        ? "Pet fountain/feeder low point: H=300mm, ≥1.5m from litter box, splash cover + braided anti-chew sleeve."
        : "自动饮水/喂食防咬低位插座 · 距地 300mm · 距猫砂盆 ≥ 1.5m，饮水机旁加防溅保护防漏电";
    case "pet_dryer_socket":
      return isEn
        ? "Pet dryer box / fur HEPA purifier point: H=350mm, keep ≥600mm ventilation clearance."
        : "宠物烘干箱/除毛净化器专用插座 · 距地 350mm · 预留 ≥ 600mm 散热净空与防毛絮安全门";
    default:
      return isEn ? "Verify final cabinet drawings before chasing walls." : "开槽弹线前与定制柜图纸复核点位净距";
  }
}

function csvEscape(v: string | number): string {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildMepHandoverSheet(opts: {
  fp: Floorplan;
  electrical: ElectricalPlan;
  plumbing?: PlumbingPlan | null;
  conflicts?: MepFurnitureConflict[];
  lang?: Lang;
}): MepHandoverSheet {
  const { fp, electrical, plumbing, conflicts = [], lang = "zh-Hans" } = opts;
  const idx = wallIndex(fp);
  const circuitMap = new Map(electrical.circuits.map((c) => [c.id, c]));
  const conflictPointIds = new Set(conflicts.map((c) => c.pointId));

  // Map pointId -> dual/three-way switch control label
  const controlLinkByPoint = new Map<string, string>();
  for (const sc of electrical.switchControls ?? []) {
    const badge =
      lang === "en"
        ? `${sc.mode === "three_way" ? "3-way" : "2-way"}: ${sc.name}`
        : sc.name;
    for (const sp of sc.switchPoints) controlLinkByPoint.set(sp.id, badge);
    for (const lp of sc.lightPoints) controlLinkByPoint.set(lp.id, badge);
  }

  const sortedRooms = [...fp.rooms].sort(
    (a, b) => (ROOM_ORDER[a.kind] ?? 20) - (ROOM_ORDER[b.kind] ?? 20) || b.area - a.area,
  );
  const kindCount = new Map<string, number>();
  const roomGroups: HandoverRoomGroup[] = [];
  const allRows: HandoverPointRow[] = [];

  for (const room of sortedRooms) {
    const prefixBase = ROOM_PREFIX[room.kind] ?? "R";
    const cnt = (kindCount.get(prefixBase) ?? 0) + 1;
    kindCount.set(prefixBase, cnt);
    const sameKindTotal = sortedRooms.filter((r) => (ROOM_PREFIX[r.kind] ?? "R") === prefixBase).length;
    const roomPrefix = sameKindTotal > 1 ? `${prefixBase}${cnt}` : prefixBase;

    const roomWalls = idx.byRoom.get(room.id) ?? [];
    const wallDisplay = (wallIdx?: number, mount?: "wall" | "ceiling" | "floor") => {
      if (mount === "ceiling") return lang === "en" ? "Ceiling" : "顶面";
      if (mount === "floor") return lang === "en" ? "Floor" : "地面";
      if (wallIdx === undefined) return lang === "en" ? "Wall" : "墙面";
      const w = wallAt(idx, room.id, wallIdx);
      const posNum = roomWalls.findIndex((x) => x.index === wallIdx) + 1;
      const extTag = w && w.exterior > 0.5 ? (lang === "en" ? "Ext" : "外墙") : (lang === "en" ? "Int" : "内墙");
      return lang === "en" ? `Wall #${posNum || wallIdx + 1} (${extTag})` : `墙 #${posNum || wallIdx + 1} (${extTag})`;
    };

    const rows: HandoverPointRow[] = [];
    let seq = 0;

    // 1. Electrical & Data points in this room
    const roomElec = electrical.points
      .filter((p) => p.roomId === room.id && p.device !== "ac_outdoor")
      .sort((a, b) => (a.wall ?? 99) - (b.wall ?? 99) || (a.s ?? 0) - (b.s ?? 0) || a.h - b.h);

    for (const p of roomElec) {
      seq++;
      const c = p.circuitId ? circuitMap.get(p.circuitId) : undefined;
      const circuitText =
        p.cls === "data"
          ? lang === "en" ? "NET Cat6" : "弱电六类网线"
          : c
            ? `${c.id} (${CLASS_LABEL[c.cls][lang]} · ${c.breakerA}A · ${c.cableMm2}mm²)`
            : CLASS_LABEL[p.cls][lang];
      const label =
        p.customLabel ??
        (p.manualKind ? MANUAL_POINT_SPECS[p.manualKind].label[lang] : DEVICE_LABEL[p.device][lang]);
      const spec = p.manualKind
        ? MANUAL_POINT_SPECS[p.manualKind].specText[lang]
        : elecDeviceSpec(p.device, p.loadW, p.neutral, lang);

      rows.push({
        code: `${roomPrefix}-${String(seq).padStart(2, "0")}`,
        pointId: p.id,
        source: p.source ?? "auto",
        overridden: Boolean(p.overridden),
        trade: p.cls === "data" ? "data" : p.device === "gas_valve" ? "gas" : "electric",
        roomId: room.id,
        roomName: room.name,
        label,
        spec,
        circuitOrSystem: circuitText,
        heightMm: Math.round(p.h * 1000),
        wallLabel: wallDisplay(p.wall, p.mount),
        offsetCm: Math.round((p.s ?? 0) * 100),
        controlLink: controlLinkByPoint.get(p.id) ?? "—",
        constructionNote: elecConstructionNote(p.device, p.note, lang),
        hasConflict: conflictPointIds.has(p.id),
        at: p.at,
        h: p.h,
      });
    }

    // 2. Plumbing & Gas fixtures in this room (skip duplicate robot_dock/gas_valve already listed via electric manualPointId)
    const manualElecIds = new Set(roomElec.map((p) => p.id));
    const roomPlumb = (plumbing?.fixtures ?? [])
      .filter((f) => f.roomId === room.id && f.kind !== "supply" && f.kind !== "stack" && !(f.manualPointId && manualElecIds.has(f.manualPointId)))
      .sort((a, b) => (a.wall ?? 99) - (b.wall ?? 99) || (a.s ?? 0) - (b.s ?? 0) || a.h - b.h);

    for (const f of roomPlumb) {
      seq++;
      const isGas = f.systems.includes("gas") || f.kind === "gas_heater" || f.kind === "gas_valve";
      const sysLabel = f.systems.map((sys) => PLUMB_SYSTEM_LABEL[sys][lang]).join(" + ");
      const label = f.customLabel ?? PLUMB_KIND_LABEL[f.kind][lang];
      const spec =
        f.kind === "shower"
          ? lang === "en" ? "Left-Hot / Right-Cold 150mm" : "左热右冷 150mm 混水阀"
          : f.drainDiameterMm
            ? `DN${f.drainDiameterMm} · ${sysLabel}`
            : sysLabel;
      const note =
        f.note ??
        (f.kind === "gas_heater"
          ? lang === "en"
            ? "GB 55009 exterior flue + cold/hot/gas + zero-cold-water return check."
            : "GB 55009 强排直通室外，距地1450mm，冷热燃气与零冷水回水口对齐"
          : f.kind === "toilet"
            ? lang === "en"
              ? "DN110 soil pit distance 305/400mm; cold valve 250mm."
              : "DN110 排污坑距 305/400mm，冷水角阀距地 250mm"
            : f.reason[lang]);

      rows.push({
        code: `${roomPrefix}-${String(seq).padStart(2, "0")}`,
        pointId: f.id,
        source: f.source ?? "auto",
        overridden: Boolean(f.overridden),
        trade: isGas ? "gas" : "plumbing",
        roomId: room.id,
        roomName: room.name,
        label,
        spec,
        circuitOrSystem: sysLabel,
        heightMm: Math.round(f.h * 1000),
        wallLabel: wallDisplay(f.wall, f.mount),
        offsetCm: Math.round((f.s ?? 0) * 100),
        controlLink: "—",
        constructionNote: note,
        hasConflict: conflictPointIds.has(f.id),
        at: f.at,
        h: f.h,
      });
    }

    if (rows.length) {
      roomGroups.push({
        roomId: room.id,
        roomName: room.name,
        roomKind: room.kind,
        areaM2: Math.round(room.area * 10) / 10,
        rows,
      });
      allRows.push(...rows);
    }
  }

  const header =
    lang === "en"
      ? ["Code", "Room", "Point Name", "Type & Spec", "Circuit / System", "Height (mm)", "Wall", "Corner Offset (cm)", "Dual/3-Way Control", "Construction Notes"]
      : ["点位编号", "所属房间", "功能名称", "类型规格", "所属回路/水路系统", "离地高度(mm)", "安装墙面", "距参考墙角(cm)", "双控/三控关系", "施工注意事项"];

  const csvLines = [
    header.map(csvEscape).join(","),
    ...allRows.map((r) =>
      [
        r.code,
        r.roomName[lang],
        r.label,
        r.spec,
        r.circuitOrSystem,
        r.heightMm,
        r.wallLabel,
        r.offsetCm,
        r.controlLink,
        r.constructionNote,
      ]
        .map(csvEscape)
        .join(","),
    ),
  ];

  return {
    generatedDate: new Date().toISOString().slice(0, 10),
    standardCode: electrical.standard.code,
    rooms: roomGroups,
    rows: allRows,
    summary: {
      totalPoints: allRows.length,
      electricPoints: allRows.filter((r) => r.trade === "electric" || r.trade === "data").length,
      plumbingGasPoints: allRows.filter((r) => r.trade === "plumbing" || r.trade === "gas").length,
      manualPoints: allRows.filter((r) => r.source === "manual").length,
      overriddenPoints: allRows.filter((r) => r.overridden).length,
      multiWayGroups: electrical.switchControls?.length ?? 0,
      conflictCount: allRows.filter((r) => r.hasConflict).length,
    },
    csv: "\uFEFF" + csvLines.join("\n"),
  };
}

/** Generates a standalone printable HTML document for electricians to tape on the jobsite wall. */
export function buildHandoverPrintHtml(sheet: MepHandoverSheet, projectTitle: string, lang: Lang): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const isEn = lang === "en";
  const title = isEn ? `Room-by-Room MEP Height Handover Sheet — ${projectTitle}` : `分房间水电点位高度交底表 — ${projectTitle}`;
  const sections = sheet.rooms
    .map(
      (grp) => `
      <section class="room-sec">
        <h2>${esc(grp.roomName[lang])} <span class="meta">${grp.areaM2} ㎡ · ${grp.rows.length} ${isEn ? "pts" : "个点位"}</span></h2>
        <table>
          <thead>
            <tr>
              <th>${isEn ? "Code" : "编号"}</th>
              <th>${isEn ? "Function" : "功能名称"}</th>
              <th>${isEn ? "Type / Spec" : "类型规格"}</th>
              <th>${isEn ? "Circuit / System" : "回路/系统"}</th>
              <th>${isEn ? "Height (mm)" : "离地高度(mm)"}</th>
              <th>${isEn ? "Wall & Offset" : "墙面 / 距角(cm)"}</th>
              <th>${isEn ? "Multi-Way" : "双控/三控"}</th>
              <th>${isEn ? "Site Notes" : "施工注意事项"}</th>
            </tr>
          </thead>
          <tbody>
            ${grp.rows
              .map(
                (r) => `
              <tr class="${r.hasConflict ? "conflict" : ""}">
                <td class="mono bold">${esc(r.code)}</td>
                <td class="bold">${esc(r.label)}${r.source === "manual" ? ` <span class="tag">${isEn ? "Manual" : "自定义"}</span>` : ""}</td>
                <td>${esc(r.spec)}</td>
                <td>${esc(r.circuitOrSystem)}</td>
                <td class="mono bold num">${r.heightMm} mm</td>
                <td class="mono">${esc(r.wallLabel)} · ${r.offsetCm} cm</td>
                <td>${esc(r.controlLink)}</td>
                <td>${esc(r.constructionNote)}${r.hasConflict ? ` <strong>[${isEn ? "CHECK CABINET CLASH" : "⚠ 与家具/柜体冲突，请复核"}]</strong>` : ""}</td>
              </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </section>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="${isEn ? "en" : "zh-CN"}">
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; color: #1f2421; margin: 0; padding: 18px 22px; background: #fff; font-size: 12px; line-height: 1.45; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #2c3e35; padding-bottom: 10px; margin-bottom: 14px; }
  h1 { margin: 0; font-size: 18px; color: #1c2b24; }
  .sub { color: #5c6660; font-size: 11px; margin-top: 3px; }
  .kpi { display: flex; gap: 14px; font-size: 11px; color: #2c3e35; }
  .room-sec { margin-bottom: 16px; break-inside: avoid; }
  h2 { font-size: 14px; margin: 0 0 6px; padding: 4px 8px; background: #f3f1ec; border-left: 4px solid #3d5a40; }
  h2 .meta { font-weight: 400; font-size: 11px; color: #666; margin-left: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #d7d2c8; padding: 5px 6px; text-align: left; vertical-align: top; }
  th { background: #faf8f4; font-weight: 600; color: #2c3e35; }
  tr.conflict { background: #fff7ed; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .bold { font-weight: 600; }
  .num { white-space: nowrap; color: #0f5132; }
  .tag { display: inline-block; padding: 1px 4px; border-radius: 3px; background: #e0f2fe; color: #0369a1; font-size: 10px; font-weight: 600; }
  .print-btn { padding: 6px 14px; background: #2c3e35; color: #fff; border: 0; border-radius: 6px; cursor: pointer; font-size: 12px; }
  @media print { .no-print { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <header>
    <div>
      <h1>${esc(title)}</h1>
      <div class="sub">${isEn ? "Standard" : "执行规范"}: ${esc(sheet.standardCode)} · ${isEn ? "Date" : "交底日期"}: ${esc(sheet.generatedDate)} · ${isEn ? "Tape on wall for chalk-line layout; verify cabinet drawings before chasing." : "工人贴墙弹线施工版 · 开槽前请与全屋定制/橱柜复核净空"}</div>
    </div>
    <div style="display:flex;align-items:center;gap:12px;">
      <div class="kpi">
        <span>${isEn ? "Total" : "总点位"}: <b>${sheet.summary.totalPoints}</b></span>
        <span>${isEn ? "Multi-way" : "双控/三控"}: <b>${sheet.summary.multiWayGroups}</b></span>
        <span>${isEn ? "Manual" : "手动新增"}: <b>${sheet.summary.manualPoints}</b></span>
      </div>
      <button class="print-btn no-print" onclick="window.print()">${isEn ? "Print / Save PDF" : "打印 / 存为 PDF"}</button>
    </div>
  </header>
  ${sections}
</body>
</html>`;
}
