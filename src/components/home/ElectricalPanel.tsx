"use client";

// 电路设计面板：需求单、点位和走线图、回路表、检查、材料汇总。所有数字来自 lib/home/electric（纯计算）。
import { useMemo, useState } from "react";
import { electricalPlan, type Circuit } from "@/lib/home/electric/plan";
import { CLASS_LABEL, DEVICE_LABEL, tr, type CircuitClass } from "@/lib/home/electric/labels";
import { COPPER_RHO, DROP_LIMIT, SIMULTANEITY } from "@/lib/home/electric/settings";
import {
  INSTALL_METHODS, KITCHEN_APPLIANCES, LAUNDRY_APPLIANCES, SMART_LEVELS, WATER_HEATERS,
  type CatalogItem, type Design, type ElectricSettings, type I18n, type Lang, type Units,
} from "@/lib/home/types";
import { PlanDiagram, type Drawing } from "./PlanTools";
import { bigInputOf, fmtRoomLen, metresFromBig, unitsOf } from "@/lib/home/units";
import { RenoQuoteCard } from "./RenoQuoteCard";

const C = {
  brief: tr("Electrical brief", "电路需求单", "電路需求單", "電気の要望"),
  smartLevel: tr("Smart home", "全屋智能", "全屋智能", "スマートホーム"),
  none: tr("Traditional", "传统布线", "傳統佈線", "従来型"),
  ready: tr("Pre-wired (ready)", "预留（推荐）", "預留（建議）", "先行配線（推奨）"),
  waterHeater: tr("Water heater", "热水器", "熱水爐", "給湯器"),
  storage: tr("Storage", "储水式", "儲水式", "貯湯式"),
  instant: tr("Instant", "即热式", "即熱式", "瞬間式"),
  noHeater: tr("None", "不装", "唔裝", "なし"),
  install: tr("Installation", "布线方式", "佈線方式", "配線方法"),
  concealed: tr("Concealed in walls", "暗埋", "暗藏", "埋込"),
  trunking: tr("Surface trunking", "明线槽", "明線槽", "露出モール"),
  ceilingVoid: tr("In false ceiling", "吊顶内", "假天花內", "天井裏"),
  kitchen: tr("Kitchen appliances", "厨房电器", "廚房電器", "キッチン家電"),
  laundry: tr("Laundry", "洗衣", "洗衣", "洗濯"),
  acRooms: tr("Split air-con in", "装分体空调的房间", "裝分體冷氣嘅房", "エアコンを付ける部屋"),
  ceilingH: tr("Ceiling height (m)", "层高（米）", "樓底（米）", "天井高（m）"),
  ceilingHFt: tr("Ceiling height (ft)", "层高（英尺）", "樓底（呎）", "天井高（ft）"),
  conduitFt: tr("Conduit ft", "线管 ft", "線管 ft", "配管 ft"),
  panelWays: tr("Spare breaker ways", "配电箱空余开关位", "配電箱空餘掣位", "分電盤の空き"),
  mainA: tr("Main switch (A)", "总开关（安）", "總掣（安）", "主幹ブレーカー（A）"),
  shelter: tr("Household shelter", "防空房", "防空房", "シェルター"),
  noShelter: tr("Not marked", "未标", "未標", "未指定"),
  optional: tr("optional", "可不填", "可以唔填", "任意"),
  save: tr("Save brief", "保存需求单", "儲存需求單", "要望を保存"),
  saved: tr("Saved", "已保存", "已儲存", "保存済み"),
  failed: tr("Could not save", "保存失败", "儲存失敗", "保存できませんでした"),
  circuits: tr("Circuits", "回路", "迴路", "回路"),
  id: tr("No.", "编号", "編號", "番号"),
  purpose: tr("Purpose", "用途", "用途", "用途"),
  points: tr("Points", "点位", "點位", "器具"),
  load: tr("Load W", "负荷 W", "負荷 W", "負荷 W"),
  current: tr("Design A", "设计电流 A", "設計電流 A", "設計電流 A"),
  breaker: tr("Breaker", "断路器", "斷路器", "ブレーカー"),
  cable: tr("Cable", "线径", "線徑", "電線"),
  rcd: tr("RCD", "漏保", "漏電保護", "漏電遮断"),
  conduit: tr("Conduit m", "线管 m", "線管 m", "配管 m"),
  drop: tr("Drop %", "电压降 %", "電壓降 %", "電圧降 %"),
  yes: tr("Yes", "有", "有", "あり"),
  no: tr("—", "—", "—", "—"),
  checks: tr("Checks", "检查", "檢查", "チェック"),
  totals: tr("Materials (sample)", "材料（示意）", "材料（示意）", "材料（目安）"),
  how: tr("How this circuit is sized", "这一路怎么算的", "呢一路點計", "この回路の計算"),
  all: tr("Show all circuits", "显示全部回路", "顯示全部迴路", "全回路を表示"),
  height: tr("height", "离地", "離地", "高さ"),
  neutral: tr("neutral wire in box", "开关盒带零线", "掣盒有零線", "中性線あり"),
  basis: tr(
    "Points follow the current plan's furniture. Routes run along the walls at ceiling level and drop vertically to each point; rooms connect over doorways or through ordinary partitions, never through suspected structural walls.",
    "点位按当前方案的家具生成。走线沿墙在顶部水平走，到点位再竖直落下；房间之间从门洞上方或普通隔墙穿过，不穿疑似承重墙。",
    "點位按目前方案嘅傢俬生成。走線沿牆喺頂部打橫行，到點位先垂直落；房與房之間由門頂或者普通間隔牆穿過，唔穿疑似承重牆。",
    "器具は現在のプランの家具配置から決めています。配線は天井際を壁沿いに通し、各器具へ垂直に下ろします。部屋間はドア上部か通常の間仕切りを通り、構造壁の疑いがある壁は通しません。",
  ),
  caution: tr(
    "Concept design with sample loads, limits and cable sizes. A licensed electrician must verify the circuits, protection and routes against local rules before any work.",
    "概念方案：负荷、上限和线径都是示意值。施工前须由持牌电工按当地规范核实回路、保护和走线。",
    "概念方案：負荷、上限同線徑都係示意數。施工前要由持牌電工按當地規例核實迴路、保護同走線。",
    "概念設計です。負荷・上限・電線サイズは目安です。工事前に有資格の電気工事士が現地の基準で回路・保護・経路を確認してください。",
  ),
};

const CLASS_COLOUR: Record<CircuitClass, string> = {
  lighting: "#b7861f", general: "#3d5a40", kitchen: "#b23a26", bathroom: "#205baa", laundry: "#6b4fa0",
  ac: "#137564", water_heater: "#d57527", hob: "#8a2b4f", oven: "#7a5a2e", data: "#8c857c",
};
const KITCHEN_LABEL: Record<(typeof KITCHEN_APPLIANCES)[number], I18n> = {
  hob: DEVICE_LABEL.hob, oven: DEVICE_LABEL.oven, dishwasher: DEVICE_LABEL.dishwasher, purifier: DEVICE_LABEL.purifier, disposer: DEVICE_LABEL.disposer,
};
const LAUNDRY_LABEL: Record<(typeof LAUNDRY_APPLIANCES)[number], I18n> = { washer: DEVICE_LABEL.washer, dryer: DEVICE_LABEL.dryer, rack: DEVICE_LABEL.rack };
const LEVEL_LABEL = { none: C.none, ready: C.ready } as const;
const HEATER_LABEL = { storage: C.storage, instant: C.instant, none: C.noHeater } as const;
const INSTALL_LABEL = { concealed: C.concealed, trunking: C.trunking, ceilingVoid: C.ceilingVoid } as const;

type Props = { fp: Drawing; design: Design; lang: Lang; catalog: Map<string, CatalogItem>; locked: boolean; onSave: (electric: Record<string, unknown>) => Promise<boolean> };

export function ElectricalPanel({ fp, design, lang, catalog, locked, onSave }: Props) {
  const t = (x: I18n) => x[lang];
  const plan = useMemo(
    () => electricalPlan({ fp, placements: design.placements, utilityPoints: design.utilityPoints, settings: design.electric, market: design.market, lookup: (id) => catalog.get(id) }),
    [fp, design.placements, design.utilityPoints, design.electric, design.market, catalog],
  );
  const [selected, setSelected] = useState<string | null>(null);
  const circuit = plan.circuits.find((c) => c.id === selected) ?? null;
  const pointById = new Map(plan.points.map((p) => [p.id, p]));
  const roomName = (id: string) => fp.rooms.find((r) => r.id === id)?.name[lang] ?? id;
  const units = unitsOf(design);
  // 点位高度、线管长度按房屋单位显示；电压降公式仍按米计算
  const len = (m: number) => fmtRoomLen(m, units);
  const { minX, maxX, minZ, maxZ } = fp.bounds;
  const span = Math.max(maxX - minX, maxZ - minZ);
  const colour = (cls: CircuitClass) => CLASS_COLOUR[cls];
  const dim = (id?: string) => (selected && id !== selected ? 0.15 : 1);

  return (
    <section className="elec-panel">
      <BriefForm key={JSON.stringify(design.electric ?? null) + fp.id + units} fp={fp} lang={lang} settings={plan.settings} market={design.market} locked={locked} onSave={onSave} open={!design.electric} units={units} />

      <div className="soft-card elec-card">
        <p className="muted small">{t(C.basis)}</p>
        <PlanDiagram fp={fp} lang={lang}>
          {(["halo", "run"] as const).map((layer) => <g key={layer}>
            {plan.circuits.flatMap((c) => c.segments.filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.005).map((s, i) => (
              <line key={`${c.id}-${i}`} x1={s.a.x} y1={s.a.z} x2={s.b.x} y2={s.b.z} vectorEffect="non-scaling-stroke" strokeLinecap="round"
                stroke={layer === "halo" ? "#fffdf9" : colour(c.cls)} strokeOpacity={layer === "halo" ? dim(c.id) * 0.9 : dim(c.id)}
                strokeWidth={(selected === c.id ? 3 : 1.8) + (layer === "halo" ? 2.4 : 0)} />
            )))}
          </g>)}
          {plan.points.map((p) => {
            const r = span * (p.mount === "ceiling" ? 0.011 : 0.009);
            const fill = colour(p.cls);
            const title = `${t(DEVICE_LABEL[p.device])} · ${roomName(p.roomId)} · ${t(C.height)} ${len(p.h)}${p.circuitId ? ` · ${p.circuitId}` : ""}${p.neutral ? ` · ${t(C.neutral)}` : ""}\n${t(p.reason)}`;
            const onClick = () => setSelected(p.circuitId && p.circuitId !== selected ? p.circuitId : null);
            const common = { opacity: dim(p.circuitId), onClick, style: { cursor: "pointer" } };
            if (p.device === "switch") return <rect key={p.id} {...common} x={p.at.x - r} y={p.at.z - r} width={r * 2} height={r * 2} fill="#fff" stroke={fill} strokeWidth={1.5} vectorEffect="non-scaling-stroke"><title>{title}</title></rect>;
            if (p.cls === "data") return <path key={p.id} {...common} d={`M${p.at.x} ${p.at.z - r * 1.3}L${p.at.x + r * 1.3} ${p.at.z}L${p.at.x} ${p.at.z + r * 1.3}L${p.at.x - r * 1.3} ${p.at.z}Z`} fill={fill}><title>{title}</title></path>;
            return <circle key={p.id} {...common} cx={p.at.x} cy={p.at.z} r={r} fill={p.mount === "ceiling" ? "#fff" : fill} stroke={fill} strokeWidth={p.mount === "ceiling" ? 2 : 1} vectorEffect="non-scaling-stroke"><title>{title}</title></circle>;
          })}
          {plan.panel && <g>
            <rect x={plan.panel.at.x - span * 0.022} y={plan.panel.at.z - span * 0.015} width={span * 0.044} height={span * 0.03} fill="#241c16" rx={span * 0.004} />
            <text x={plan.panel.at.x} y={plan.panel.at.z + span * 0.008} textAnchor="middle" fontSize={span * 0.02} fill="#fff">DB</text>
            <title>{t(DEVICE_LABEL.panel)}</title>
          </g>}
        </PlanDiagram>
        <div className="elec-legend small">
          {[...new Set(plan.points.map((p) => p.cls))].map((cls) => <span key={cls}><i style={{ background: colour(cls) }} />{t(CLASS_LABEL[cls])}</span>)}
        </div>
      </div>

      <div className="soft-card elec-card">
        <div className="row-between">
          <h3 className="serif">{t(C.circuits)} · {plan.circuits.length} · {plan.voltage} V</h3>
          {selected && <button type="button" className="btn-pill ghost small" onClick={() => setSelected(null)}>{t(C.all)}</button>}
        </div>
        <div className="elec-table-wrap">
          <table className="elec-table">
            <thead><tr>{[C.id, C.purpose, C.points, C.load, C.current, C.breaker, C.cable, C.rcd, units === "imperial" ? C.conduitFt : C.conduit, C.drop].map((h, i) => <th key={i} className={i > 1 ? "num" : undefined}>{t(h)}</th>)}</tr></thead>
            <tbody>
              {plan.circuits.map((c) => (
                <tr key={c.id} aria-selected={selected === c.id} onClick={() => setSelected(selected === c.id ? null : c.id)}>
                  <td className="elec-id"><i className="elec-dot" style={{ background: colour(c.cls) }} />{c.id}</td>
                  <td>{t(CLASS_LABEL[c.cls])}<span className="muted"> · {c.rooms.map(roomName).join("、")}</span></td>
                  <td className="num">{c.points.length}{c.unreached.length ? <span className="chip warn">−{c.unreached.length}</span> : null}</td>
                  <td className="num">{c.loadW}</td>
                  <td className="num">{c.designA}</td>
                  <td className="num">{c.breakerA} A</td>
                  <td className="num">{c.cableMm2} mm²</td>
                  <td className="num">{c.rcd ? t(C.yes) : t(C.no)}</td>
                  <td className="num">{plan.panel ? (units === "imperial" ? Math.round(c.lengthM * 3.2808 * 10) / 10 : c.lengthM) : "—"}</td>
                  <td className="num">{plan.panel ? c.dropPct : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {circuit && <CircuitDetail c={circuit} voltage={plan.voltage} lang={lang} points={circuit.points.map((id) => pointById.get(id)!).filter(Boolean)} roomName={roomName} len={len} />}
      </div>

      <div className="soft-card elec-card">
        <h3 className="serif">{t(C.checks)}</h3>
        <ul className="elec-issues">
          {plan.issues.map((i, k) => (
            <li key={k} onClick={i.circuitId ? () => setSelected(i.circuitId!) : undefined}>
              <span className={`chip ${i.level === "info" ? "plain" : i.level}`}>{i.level === "info" ? "i" : "!"}</span>
              <span>{t(i.message)}</span>
            </li>
          ))}
        </ul>
        <h3 className="serif">{t(C.totals)}</h3>
        <Totals plan={plan} lang={lang} />
        <p className="muted small">{t(C.caution)}</p>
      </div>

      <RenoQuoteCard design={design} plan={plan} fp={fp} lang={lang} locked={locked} />
    </section>
  );
}

function Totals({ plan, lang }: { plan: ReturnType<typeof electricalPlan>; lang: Lang }) {
  const x = plan.totals;
  const cable = Object.entries(x.cableM).sort((a, b) => Number(a[0]) - Number(b[0])).map(([mm2, m]) => `${mm2} mm² ${m} m`).join(" · ");
  const lines: I18n[] = [
    tr(`Conduit ${x.conduitM} m (one conduit per circuit)`, `线管 ${x.conduitM} m（一管一回路）`, `線管 ${x.conduitM} m（一管一迴路）`, `配管 ${x.conduitM} m（1回路1配管）`),
    tr(`Cable ${cable || "—"} (live, neutral and earth: conduit length × 3)`, `电线 ${cable || "—"}（火、零、地三根：线管长度 × 3）`, `電線 ${cable || "—"}（火、零、地三條：線管長度 × 3）`, `電線 ${cable || "—"}（L・N・PEの3本：配管長 × 3）`),
    tr(`${x.boxes} wall boxes, ${x.junctions} junction boxes at branches`, `底盒 ${x.boxes} 个，分支接线盒 ${x.junctions} 个`, `底盒 ${x.boxes} 個，分支接線盒 ${x.junctions} 個`, `壁ボックス ${x.boxes} 個、分岐ジョイントボックス ${x.junctions} 個`),
    tr(`Estimated demand ${x.demandA} A = sum of circuit design currents × ${SIMULTANEITY}`, `估算总需求 ${x.demandA} A = 各回路设计电流之和 × ${SIMULTANEITY}`, `估算總需求 ${x.demandA} A = 各迴路設計電流之和 × ${SIMULTANEITY}`, `推定需要電流 ${x.demandA} A = 各回路の設計電流の合計 × ${SIMULTANEITY}`),
  ];
  return <ul className="elec-totals small">{lines.map((l, i) => <li key={i}>{l[lang]}</li>)}</ul>;
}

function CircuitDetail({ c, voltage, lang, points, roomName, len }: { c: Circuit; voltage: number; lang: Lang; points: ReturnType<typeof electricalPlan>["points"]; roomName: (id: string) => string; len: (m: number) => string }) {
  const sizing = tr(
    `I = ${c.loadW} W × ${c.diversity} ÷ ${voltage} V = ${c.designA} A → ${c.breakerA} A breaker (≥ 1.25 × I and the minimum for ${CLASS_LABEL[c.cls].en.toLowerCase()}) → ${c.baseCableMm2} mm²`,
    `I = ${c.loadW} W × ${c.diversity} ÷ ${voltage} V = ${c.designA} A → ${c.breakerA} A 断路器（≥ 1.25 × I，且不低于${CLASS_LABEL[c.cls]["zh-Hans"]}回路下限）→ ${c.baseCableMm2} mm²`,
    `I = ${c.loadW} W × ${c.diversity} ÷ ${voltage} V = ${c.designA} A → ${c.breakerA} A 斷路器（≥ 1.25 × I，而且唔低過${CLASS_LABEL[c.cls]["zh-Hant"]}迴路下限）→ ${c.baseCableMm2} mm²`,
    `I = ${c.loadW} W × ${c.diversity} ÷ ${voltage} V = ${c.designA} A → ${c.breakerA} A ブレーカー（1.25 × I 以上かつ${CLASS_LABEL[c.cls].ja}回路の下限以上）→ ${c.baseCableMm2} mm²`,
  );
  const drop = tr(
    `Voltage drop = 2 × ${c.farthestM} m × ${c.designA} A × ${COPPER_RHO} ÷ ${c.cableMm2} mm² = ${c.dropV} V (${c.dropPct}%, limit ${DROP_LIMIT * 100}%)`,
    `电压降 = 2 × ${c.farthestM} m × ${c.designA} A × ${COPPER_RHO} ÷ ${c.cableMm2} mm² = ${c.dropV} V（${c.dropPct}%，上限 ${DROP_LIMIT * 100}%）`,
    `電壓降 = 2 × ${c.farthestM} m × ${c.designA} A × ${COPPER_RHO} ÷ ${c.cableMm2} mm² = ${c.dropV} V（${c.dropPct}%，上限 ${DROP_LIMIT * 100}%）`,
    `電圧降 = 2 × ${c.farthestM} m × ${c.designA} A × ${COPPER_RHO} ÷ ${c.cableMm2} mm² = ${c.dropV} V（${c.dropPct}%、上限 ${DROP_LIMIT * 100}%）`,
  );
  return (
    <div className="elec-detail">
      <strong>{C.how[lang]}</strong>
      <code>{sizing[lang]}</code>
      <code>{drop[lang]}</code>
      <ul>
        {points.map((p) => (
          <li key={p.id}>
            <b>{DEVICE_LABEL[p.device][lang]}</b> · {roomName(p.roomId)} · {C.height[lang]} {len(p.h)}{p.loadW ? ` · ${p.loadW} W` : ""}
            <span className="muted"> — {p.reason[lang]}{p.neutral ? ` · ${C.neutral[lang]}` : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BriefForm({ fp, lang, settings, market, locked, onSave, open, units }: { fp: Drawing; lang: Lang; settings: ReturnType<typeof electricalPlan>["settings"]; market: string; locked: boolean; onSave: Props["onSave"]; open: boolean; units: Units }) {
  const t = (x: I18n) => x[lang];
  const [draft, setDraft] = useState(settings);
  const [status, setStatus] = useState<"saving" | "saved" | "failed" | null>(null);
  const change = (patch: Partial<typeof draft>) => {
    setDraft({ ...draft, ...patch });
    setStatus(null);
  };
  const toggle = <T extends string>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const num = (value: string) => (value.trim() === "" ? undefined : Number(value));
  const rooms = fp.rooms.filter((r) => r.id !== draft.shelterRoomId && r.kind !== "bathroom" && r.kind !== "balcony");

  async function save() {
    setStatus("saving");
    const body: Record<string, unknown> = {
      smartLevel: draft.smartLevel, waterHeater: draft.waterHeater, install: draft.install, kitchen: draft.kitchen, laundry: draft.laundry,
      acRooms: draft.acRooms, ceilingH: draft.ceilingH,
      panelWays: draft.panelWays ?? null, mainA: draft.mainA ?? null, shelterRoomId: draft.shelterRoomId ?? null,
    };
    setStatus((await onSave(body)) ? "saved" : "failed");
  }

  return (
    <details className="soft-card elec-card" open={open}>
      <summary className="serif">{t(C.brief)}</summary>
      <div className="elec-form">
        <label>{t(C.smartLevel)}
          <select value={draft.smartLevel} disabled={locked} onChange={(e) => change({ smartLevel: e.target.value as ElectricSettings["smartLevel"] })}>
            {SMART_LEVELS.map((v) => <option key={v} value={v}>{t(LEVEL_LABEL[v])}</option>)}
          </select>
        </label>
        <label>{t(C.waterHeater)}
          <select value={draft.waterHeater} disabled={locked} onChange={(e) => change({ waterHeater: e.target.value as ElectricSettings["waterHeater"] })}>
            {WATER_HEATERS.map((v) => <option key={v} value={v}>{t(HEATER_LABEL[v])}</option>)}
          </select>
        </label>
        <label>{t(C.install)}
          <select value={draft.install} disabled={locked} onChange={(e) => change({ install: e.target.value as ElectricSettings["install"] })}>
            {INSTALL_METHODS.map((v) => <option key={v} value={v}>{t(INSTALL_LABEL[v])}</option>)}
          </select>
        </label>
        <label>{t(units === "imperial" ? C.ceilingHFt : C.ceilingH)}
          {units === "imperial"
            ? <input type="number" min={7.2} max={13.1} step={0.1} defaultValue={bigInputOf(draft.ceilingH ?? 2.6, units)} disabled={locked} onChange={(e) => change({ ceilingH: Math.round(metresFromBig(num(e.target.value) ?? 8.5, units) * 100) / 100 })} />
            : <input type="number" min={2.2} max={4} step={0.05} value={draft.ceilingH} disabled={locked} onChange={(e) => change({ ceilingH: num(e.target.value) ?? 2.6 })} />}
        </label>
        <label>{t(C.panelWays)}
          <input type="number" min={1} max={60} step={1} placeholder={t(C.optional)} value={draft.panelWays ?? ""} disabled={locked} onChange={(e) => change({ panelWays: num(e.target.value) })} />
        </label>
        <label>{t(C.mainA)}
          <input type="number" min={10} max={200} step={1} placeholder={t(C.optional)} value={draft.mainA ?? ""} disabled={locked} onChange={(e) => change({ mainA: num(e.target.value) })} />
        </label>
        {market.toUpperCase() === "SG" && (
          <label>{t(C.shelter)}
            <select value={draft.shelterRoomId ?? ""} disabled={locked} onChange={(e) => {
              const id = e.target.value || undefined;
              change({ shelterRoomId: id, acRooms: draft.acRooms.filter((r) => r !== id) });
            }}>
              <option value="">{t(C.noShelter)}</option>
              {fp.rooms.map((r) => <option key={r.id} value={r.id}>{r.name[lang]}</option>)}
            </select>
          </label>
        )}
      </div>
      <fieldset className="elec-checks" disabled={locked}>
        <legend>{t(C.kitchen)}</legend>
        {KITCHEN_APPLIANCES.map((v) => <label key={v}><input type="checkbox" checked={draft.kitchen.includes(v)} onChange={() => change({ kitchen: toggle(draft.kitchen, v) })} />{t(KITCHEN_LABEL[v])}</label>)}
      </fieldset>
      <fieldset className="elec-checks" disabled={locked}>
        <legend>{t(C.laundry)}</legend>
        {LAUNDRY_APPLIANCES.map((v) => <label key={v}><input type="checkbox" checked={draft.laundry.includes(v)} onChange={() => change({ laundry: toggle(draft.laundry, v) })} />{t(LAUNDRY_LABEL[v])}</label>)}
      </fieldset>
      <fieldset className="elec-checks" disabled={locked}>
        <legend>{t(C.acRooms)}</legend>
        {rooms.map((r) => <label key={r.id}><input type="checkbox" checked={draft.acRooms.includes(r.id)} onChange={() => change({ acRooms: toggle(draft.acRooms, r.id) })} />{r.name[lang]}</label>)}
      </fieldset>
      <div className="plan-toolbar">
        <button type="button" className="btn-pill primary small" disabled={locked || status === "saving"} onClick={() => void save()}>{t(C.save)}</button>
        {status === "saved" && <span role="status" className="muted small">{t(C.saved)}</span>}
        {status === "failed" && <span role="status" className="small" style={{ color: "var(--risk)" }}>{t(C.failed)}</span>}
      </div>
    </details>
  );
}
