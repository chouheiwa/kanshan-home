"use client";

import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { DEFAULT_FINISHES, FLOORS, WALLPAPERS } from "@/lib/home/finishes";
import { roomInterior, wallSegments } from "@/lib/home/geometry";
import { distanceToEdge, ROOM_KINDS } from "@/lib/home/importPlan";
import { pointInPolygon } from "@/lib/home/layout";
import { utilityRoutes } from "@/lib/home/utilities";
import { UTILITY_KINDS, type Finishes, type Floorplan, type ImportedFloorplan, type Lang, type Pt, type Units, type UtilityPoint } from "@/lib/home/types";
import { fmtArea, fmtRoomLen, metresFromBig } from "@/lib/home/units";

const copy = {
  upload: ["Import floor plan", "匯入戶型圖", "間取り図を取り込む", "导入户型图"],
  file: ["Drawing (PNG, DXF, DWG · up to 5 MB)", "圖紙（PNG、DXF、DWG，最多 5 MB）", "図面（PNG・DXF・DWG、最大5 MB）", "图纸（PNG、DXF、DWG，最多 5 MB）"],
  width: ["Actual plan width (m)", "圖上戶型嘅實際闊度（米）", "間取り全体の実際の幅（m）", "户型的实际宽度（米）"],
  widthFt: ["Actual plan width (ft)", "圖上戶型嘅實際闊度（呎）", "間取り全体の実際の幅（ft）", "户型的实际宽度（英尺）"],
  scale: ["PNG needs a width. CAD can use the drawing’s units.", "PNG 要填實際闊度，CAD 可以用圖紙單位。", "PNGでは幅が必須です。CADは図面の単位を使用できます。", "PNG 需要填写实际宽度，CAD 可以使用图纸单位。"],
  vision: ["If a vision model is configured, the PNG is sent to that service for recognition.", "如果已設定視覺模型，PNG 會交俾該服務識別。", "画像認識モデルが設定されている場合、PNGはそのサービスに送信されます。", "如果已配置视觉模型，PNG 会发送给该服务识别。"],
  recognize: ["Recognize drawing", "識別圖紙", "図面を認識", "识别图纸"],
  recognizing: ["Recognizing…", "識別緊…", "認識中…", "正在识别…"],
  review: ["Review recognized rooms", "核對識別結果", "認識結果を確認", "核对识别结果"],
  retry: ["Choose another drawing", "重新選擇圖紙", "図面を選び直す", "重新选择图纸"],
  original: ["Original drawing", "原始戶型圖", "元の図面", "原始户型图"],
  clues: ["Wall clues: %s by label · %s by thickness", "牆體線索：圖上標註 %s 段 · 粗牆 %s 段", "壁の手がかり：図面表記 %s 件・厚み %s 件", "墙体线索：图上标注 %s 段 · 粗墙 %s 段"],
  clueLabel: ["Structural label on drawing", "圖紙有結構標註", "図面に構造の表記あり", "图纸有结构标注"],
  clueThickness: ["Unusually thick wall", "較厚嘅牆體", "厚みのある壁", "较厚的墙体"],
  pointType: ["Point type", "點位類型", "設備の種類", "点位类型"],
  door: ["Edit doors", "修正門位", "ドア位置を修正", "修正门位"],
  doors: ["Click a wall to add a door. Click a door to remove it.", "點牆加入門位，再點門位可以刪除。", "壁をクリックしてドアを追加し、ドアをクリックして削除します。", "点击墙体添加门，再次点击门可以删除。"],
  close: ["Close", "關閉", "閉じる", "关闭"],
  start: ["Use this floor plan", "用呢個戶型", "この間取りを使う", "使用这个户型"],
  saving: ["Saving…", "儲存緊…", "保存中…", "正在保存…"],
  saved: ["Saved", "已儲存", "保存済み", "已保存"],
  failed: ["The plan could not be saved. Try again.", "戶型儲存失敗，請再試。", "間取りを保存できませんでした。", "户型保存失败，请重试。"],
  confirm: ["I checked the room outlines and scale.", "我已核對房間輪廓同尺寸。", "部屋の輪郭と縮尺を確認しました。", "我已核对房间轮廓和尺寸。"],
  structural: ["Orange marks walls to verify. Check the original structural drawings with a qualified professional before any alteration.", "橙色標出待核實牆體。拆改前請合資格專業人士核對原建築結構圖。", "橙色は要確認の壁です。変更前に専門家に構造図面の確認を依頼してください。", "橙色标出的是待核实墙体。拆改前请让有资质的专业人士核对原建筑结构图。"],
  source: ["Mark the existing panel, water inlet, drain stack(s), fibre box and outdoor AC ledge. Then add any extra outlets or fixtures.", "先標出現有配電箱、入水位、排水立管（可標多條）、弱電箱同冷氣室外機位。", "既存の分電盤・給水口・排水立管（複数可）・光回線ボックス・室外機位置を指定します。", "先标出现有配电箱、进水口、排水立管（可标多根）、弱电箱和空调外机位。"],
  caution: ["Concept sketch for site review. A qualified professional should verify routing, levels, drainage falls and protections before installation.", "走線草案供現場覆核。施工前由合資格專業人士確認路徑、標高、排水坡度同保護措施。", "現地確認用の概略図です。施工前に専門家が配線・配管経路、高さ、排水勾配、保護設備を確認してください。", "走线草案仅供现场复核。施工前须由有资质的专业人士确认路径、标高、排水坡度和保护措施。"],
  pending: ["%s points have no route. Check the source and verified doors.", "%s 個點位未搵到路徑，請核對起點同門位。", "%s 点の経路を作成できません。起点と確認済みのドアを確認してください。", "%s 个点位没有找到路径，请核对起点和门位。"],
  undo: ["Undo point", "撤銷點位", "点を取り消す", "撤销点位"],
  clear: ["Clear points", "清除點位", "点をすべて消す", "清除点位"],
  save: ["Save", "儲存", "保存", "保存"],
  panel: ["Electrical panel", "配電箱", "分電盤", "配电箱"],
  supply: ["Water inlet", "入水位", "給水口", "进水口"],
  stack: ["Drain stack (multi)", "排水立管（可多標）", "排水立管（複数可）", "排水立管（可标多根）"],
  network: ["Fibre / weak-current box", "光纖 / 弱電箱", "光回線・弱電ボックス", "光纤 / 弱电箱"],
  ac_outdoor: ["Outdoor AC ledge (multi)", "冷氣外機位（可多標）", "室外機位置（複数可）", "空调外机位（可标多个）"],
  power: ["Outlet", "插座", "コンセント", "插座"],
  water: ["Water fixture", "用水設備", "給水器具", "用水设备"],
  drain: ["Drain point", "排水點", "排水口", "排水点"],
  living: ["Living room", "客飯廳", "リビング", "客饭厅"],
  bedroom: ["Bedroom", "睡房", "寝室", "卧室"],
  kitchen: ["Kitchen", "廚房", "キッチン", "厨房"],
  bathroom: ["Bathroom", "浴室", "浴室", "浴室"],
  balcony: ["Balcony", "露台", "バルコニー", "露台"],
  other: ["Other room", "其他房間", "その他", "其他房间"],
  wallColor: ["Wall colour", "牆身顏色", "壁の色", "墙面颜色"],
  wallpaper: ["Wallpaper", "牆紙", "壁紙", "墙纸"],
  floor: ["Floor", "地板", "床材", "地板"],
  plain: ["Plain", "素色", "無地", "素色"],
  linen: ["Linen", "亞麻紋", "リネン調", "亚麻纹"],
  stripe: ["Stripe", "直間紋", "ストライプ", "直间纹"],
  oak: ["Oak", "橡木", "オーク", "橡木"],
  walnut: ["Walnut", "胡桃木", "ウォールナット", "胡桃木"],
  tile: ["Tile", "瓷磚", "タイル", "瓷砖"],
} satisfies Record<string, [string, string, string, string]>;
const languageIndex: Record<Lang, number> = { en: 0, "zh-Hant": 1, ja: 2, "zh-Hans": 3 };
function translate(lang: Lang) {
  return (key: keyof typeof copy) => copy[key][languageIndex[lang]];
}

function Modal({ children, title, onClose, closeLabel }: { children: ReactNode; title: string; onClose: () => void; closeLabel: string }) {
  return (
    <dialog
      className="plan-dialog"
      ref={(node) => { if (node && !node.open) node.showModal(); }}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      aria-label={title}
    >
      <header><h2>{title}</h2><button className="btn small-btn" onClick={onClose}>{closeLabel}</button></header>
      {children}
    </dialog>
  );
}

export type Drawing = Floorplan & Partial<Pick<ImportedFloorplan, "wallClues">>;
type DiagramRoutes = ReturnType<typeof utilityRoutes>;
const colours: Record<UtilityPoint["kind"], string> = {
  panel: "#955315", power: "#955315",
  supply: "#205baa", water: "#205baa",
  stack: "#137564", drain: "#137564",
  network: "#7c3aed",
  ac_outdoor: "#0f766e",
};

/** children：叠加在户型上的 SVG（坐标 = 户型米制坐标，y 轴即 z） */
export function PlanDiagram({ fp, lang, points = [], routes = [], onPick, children }: { fp: Drawing; lang: Lang; points?: UtilityPoint[]; routes?: DiagramRoutes; onPick?: (p: Pt) => void; children?: ReactNode }) {
  const { minX, minZ, maxX, maxZ } = fp.bounds;
  const span = Math.max(maxX - minX, maxZ - minZ);
  const inset = span * 0.06;
  const walls = useMemo(() => wallSegments(fp), [fp]);
  const t = translate(lang);

  function pick(event: MouseEvent<SVGSVGElement>) {
    if (!onPick) return;
    const svg = event.currentTarget;
    const transform = svg.getScreenCTM();
    if (!transform) return;
    const location = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
    onPick({ x: Math.round(location.x * 1000) / 1000, z: Math.round(location.y * 1000) / 1000 });
  }

  return (
    <svg className={`plan-diagram${onPick ? " plan-diagram-pick" : ""}`} viewBox={`${minX - inset} ${minZ - inset} ${maxX - minX + inset * 2} ${maxZ - minZ + inset * 2}`} onClick={onPick ? pick : undefined} role="img" aria-label={t("review")}>
      {fp.rooms.map((room) => {
        const c = roomInterior(room.polygon);
        return <g key={room.id}>
          <polygon fill="#fbf7ef" points={room.polygon.map((p) => `${p.x},${p.z}`).join(" ")} />
          <text x={c.x} y={c.z} textAnchor="middle" fontSize={Math.min(0.27, span / 45)} fill="#5e594f">{room.name[lang]}</text>
        </g>;
      })}
      {walls.map(({ a, b }, i) => <line key={i} x1={a.x} y1={a.z} x2={b.x} y2={b.z} stroke="#3f463b" strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinecap="round" />)}
      {fp.doors.map((d) => <circle key={d.id} cx={d.x} cy={d.z} r={span * 0.013} fill="#7a8d6d"><title>{t("door")}</title></circle>)}
      {fp.wallClues?.map(({ a, b, reason }, i) => <line key={i} x1={a.x} y1={a.z} x2={b.x} y2={b.z} stroke="#d57527" strokeWidth={4} strokeDasharray={reason === "thick" ? "5 4" : undefined} vectorEffect="non-scaling-stroke"><title>{t(reason === "label" ? "clueLabel" : "clueThickness")}</title></line>)}
      {routes.flatMap(({ path, point }, i) => path ? <polyline key={i} points={path.map((p) => `${p.x},${p.z}`).join(" ")} fill="none" stroke={colours[point.kind]} strokeWidth={2} strokeDasharray={point.kind === "drain" ? "3 4" : "6 3"} vectorEffect="non-scaling-stroke" /> : [])}
      {points.map((p, i) => <circle key={i} cx={p.x} cy={p.z} r={span * 0.017} fill={colours[p.kind]} stroke="#fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke"><title>{t(p.kind)}</title></circle>)}
      {children}
    </svg>
  );
}

export function FloorplanImport({ lang, onClose, onSave, units = "metric" }: { lang: Lang; onClose: () => void; onSave: (plan: ImportedFloorplan) => Promise<boolean>; units?: Units }) {
  const t = translate(lang);
  const [plan, setPlan] = useState<ImportedFloorplan | null>(null);
  const [fileName, setFileName] = useState("");
  const [sourceImage, setSourceImage] = useState("");
  useEffect(() => () => { if (sourceImage) URL.revokeObjectURL(sourceImage); }, [sourceImage]);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [editDoors, setEditDoors] = useState(false);
  const [error, setError] = useState("");
  const format = fileName.split(".").pop()?.toLowerCase();
  async function recognize(form: HTMLFormElement) {
    const data = new FormData(form);
    const file = data.get("plan");
    if (!(file instanceof File) || !file.size || !format) return;
    setBusy(true);
    setError("");
    try {
      const query = new URLSearchParams({ format });
      const width = String(data.get("width") ?? "").trim();
      // 英制用户填英尺，接口按米收
      if (width) query.set("width", units === "imperial" ? String(Math.round(metresFromBig(Number(width), "imperial") * 1000) / 1000) : width);
      const res = await fetch(`/api/floorplan/import?${query}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setPlan(body);
      setSourceImage(format === "png" ? URL.createObjectURL(file) : "");
      setConfirmed(false);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  function doorAt(p: Pt) {
    if (!plan) return;
    const nearest = plan.doors.find((d) => Math.hypot(p.x - d.x, p.z - d.z) < 0.28);
    if (nearest) {
      setPlan({ ...plan, doors: plan.doors.filter((d) => d.id !== nearest.id) });
      setConfirmed(false);
      return;
    }
    let closest: Pt | null = null;
    let gap = 0.4;
    for (const r of plan.rooms) r.polygon.forEach((a, i) => {
      const b = r.polygon[(i + 1) % r.polygon.length];
      const dist = distanceToEdge(p, a, b);
      if (dist >= gap) return;
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
      gap = dist;
      closest = { x: a.x + t * dx, z: a.z + t * dz };
    });
    if (closest && plan.doors.length < 72) {
      const at: Pt = closest;
      setPlan({ ...plan, doors: [...plan.doors, { ...at, id: crypto.randomUUID(), rad: 0 }] });
      setConfirmed(false);
    }
  }

  return (
    <Modal title={t("upload")} onClose={busy ? () => {} : onClose} closeLabel={t("close")}>
      {!plan ? (
        <form className="plan-upload" onSubmit={(e) => { e.preventDefault(); void recognize(e.currentTarget); }}>
          <label>{t("file")}<input name="plan" type="file" accept=".png,.dxf,.dwg" required disabled={busy} onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")} /></label>
          <label>{t(units === "imperial" ? "widthFt" : "width")}<input name="width" type="number" min={units === "imperial" ? 3 : 1} max={units === "imperial" ? 200 : 60} step="any" required={format === "png"} disabled={busy} /></label>
          <p>{t("scale")}</p>
          {format === "png" && <p>{t("vision")}</p>}
          <button className="btn primary" disabled={busy}>{t(busy ? "recognizing" : "recognize")}</button>
        </form>
      ) : (
        <div className="plan-review">
          <div className="plan-toolbar">
            <h3>{t("review")} · {fmtArea(plan.rooms.reduce((sum, room) => sum + room.area, 0), units)}</h3>
            <button className="btn small-btn" disabled={busy} onClick={() => { setPlan(null); setSourceImage(""); setError(""); setEditDoors(false); }}>{t("retry")}</button>
          </div>
          <PlanDiagram fp={plan} lang={lang} onPick={editDoors && !busy ? doorAt : undefined} />
          <p>{fmtRoomLen(plan.bounds.maxX - plan.bounds.minX, units)} × {fmtRoomLen(plan.bounds.maxZ - plan.bounds.minZ, units)}</p>
          {sourceImage && <details>
            <summary>{t("original")}</summary>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="plan-original" src={sourceImage} alt={t("original")} />
          </details>}
          <p>{t("structural")}</p>
          <label><input type="checkbox" checked={editDoors} onChange={(e) => setEditDoors(e.target.checked)} /> {t("door")}</label>
          {editDoors && <p>{t("doors")}</p>}
          <div className="plan-room-list">
            {plan.rooms.map((room) => <label key={room.id}>{room.name[lang]} · {fmtArea(room.area, units)}
              <select value={room.kind} disabled={busy} onChange={(e) => {
                const kind = ROOM_KINDS.find((k) => k === e.target.value);
                if (!kind) return;
                setPlan({ ...plan, rooms: plan.rooms.map((r) => r.id === room.id ? { ...r, kind } : r) });
              }}>
                {ROOM_KINDS.map((kind) => <option key={kind} value={kind}>{t(kind)}</option>)}
              </select>
            </label>)}
          </div>
          <label><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> {t("confirm")}</label>
          <button className="btn primary" disabled={!confirmed || busy} onClick={async () => {
            setBusy(true);
            setError("");
            if (!await onSave(plan)) setError(t("failed"));
            setBusy(false);
          }}>{t(busy ? "saving" : "start")}</button>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>
  );
}

export function UtilityEditor({ fp, initial, initialKind, lang, onSave }: { fp: Drawing; initial: UtilityPoint[]; initialKind?: UtilityPoint["kind"]; lang: Lang; onSave: (points: UtilityPoint[]) => Promise<boolean> }) {
  const t = translate(lang);
  const [points, setPoints] = useState(initial);
  const [kind, setKind] = useState<UtilityPoint["kind"]>(initialKind ?? "panel");
  useEffect(() => { if (initialKind) setKind(initialKind); }, [initialKind]);
  const [status, setStatus] = useState<"saving" | "saved" | "failed" | null>(null);
  const routes = useMemo(() => utilityRoutes(fp, points), [fp, points]);
  const missing = routes.filter((r) => !r.path).length;

  function nearExterior(p: Pt) {
    return fp.rooms.some((r) => r.polygon.some((a, i) => distanceToEdge(p, a, r.polygon[(i + 1) % r.polygon.length]) <= 0.85));
  }

  function change(next: UtilityPoint[]) { setPoints(next); setStatus(null); }
  return (
    <section className="utility-editor">
      <div className="plan-toolbar">
        <p>{t("source")}</p>
        <select aria-label={t("pointType")} value={kind} onChange={(e) => setKind(e.target.value as UtilityPoint["kind"])}>
          {UTILITY_KINDS.map((k) => <option key={k} value={k}>{t(k)}</option>)}
        </select>
      </div>
      <PlanDiagram fp={fp} lang={lang} points={points} routes={routes} onPick={(p) => {
        if (status === "saving") return;
        const inside = fp.rooms.some((r) => pointInPolygon(p, r.polygon));
        if (!inside && !(kind === "ac_outdoor" && nearExterior(p))) return;
        const singleOrigin = kind === "panel" || kind === "supply" || kind === "network";
        const base = singleOrigin ? points.filter((point) => point.kind !== kind) : points;
        if ((kind === "stack" || kind === "ac_outdoor") && base.filter((pt) => pt.kind === kind).length >= 4) return;
        if (base.length < 48) change([...base, { ...p, kind }]);
      }} />
      <div className="plan-services small">
        {(["panel", "supply", "stack", "network", "ac_outdoor"] as const).map((id) => <span key={id} style={{ color: colours[id] }}>● {t(id)}</span>)}
      </div>
      <div className="plan-toolbar">
        <button className="btn small-btn" disabled={!points.length || status === "saving"} onClick={() => change(points.slice(0, -1))}>{t("undo")}</button>
        <button className="btn small-btn" disabled={!points.length || status === "saving"} onClick={() => change([])}>{t("clear")}</button>
        <button className="btn small-btn primary" disabled={status === "saving"} onClick={async () => {
          setStatus("saving");
          setStatus(await onSave(points) ? "saved" : "failed");
        }}>{t("save")}</button>
        {status && <span role="status">{t(status)}</span>}
      </div>
      {missing > 0 && <p>{t("pending").replace("%s", String(missing))}</p>}
      <p>{t("caution")}</p>
    </section>
  );
}

export function WallReview({ fp, lang }: { fp: Drawing; lang: Lang }) {
  const t = translate(lang);
  const labels = fp.wallClues?.filter((clue) => clue.reason === "label").length ?? 0;
  const thick = fp.wallClues?.filter((clue) => clue.reason === "thick").length ?? 0;
  return (
    <section className="utility-editor">
      <PlanDiagram fp={fp} lang={lang} />
      <p>{t("clues").replace("%s", String(labels)).replace("%s", String(thick))}</p>
      <p>{t("structural")}</p>
    </section>
  );
}

export function FinishControls({ initial, lang, disabled, onSave }: { initial?: Finishes; lang: Lang; disabled: boolean; onSave: (values: Finishes) => void }) {
  const t = translate(lang);
  const f = initial ?? DEFAULT_FINISHES;
  return (
    <form className="plan-finish" key={JSON.stringify(f)} onSubmit={(e) => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      onSave({ wallColor: String(form.get("colour")), wallpaper: form.get("wallpaper") as Finishes["wallpaper"], floor: form.get("floor") as Finishes["floor"] });
    }}>
      <label>{t("wallColor")}<input name="colour" type="color" defaultValue={f.wallColor} disabled={disabled} /></label>
      <label>{t("wallpaper")}<select name="wallpaper" defaultValue={f.wallpaper} disabled={disabled}>
        {WALLPAPERS.map((w) => <option key={w} value={w}>{t(w)}</option>)}
      </select></label>
      <label>{t("floor")}<select name="floor" defaultValue={f.floor} disabled={disabled}>
        {FLOORS.map((item) => <option key={item} value={item}>{t(item)}</option>)}
      </select></label>
      <button className="btn small-btn" disabled={disabled}>{t("save")}</button>
    </form>
  );
}
