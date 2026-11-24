"use client";

// Stage 6: C-end Lighting Simulation & Year-Round Sun Study panel.
// 5 one-click lighting mood cards, season + time-of-day sun-study slider, interactive 2D SVG Lux heatmap & sunlight
// penetration preview, per-room Lux health cards with pass/dim/glare badges & west-sun alerts, 4 languages + metric/imperial.
import { useEffect, useMemo, useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import { electricalPlan } from "@/lib/home/electric/plan";
import { roomInterior, wallSegments } from "@/lib/home/geometry";
import {
  CARDINAL_LABEL,
  LIGHTING_PRESET_LIST,
  LIGHTING_PRESETS,
  SEASONS,
  SEASON_LABEL,
  analyzeLighting,
  defaultLightingSettings,
  kelvinToHex,
  type LightingMood,
  type LightingSettings,
  type RoomIlluminanceReport,
  type RoomSunReport,
  type Season,
} from "@/lib/home/lighting";
import { northText } from "@/lib/home/north";
import type { CatalogItem, Design, Floorplan, Lang } from "@/lib/home/types";
import { fmtArea, fmtRoomLen, unitsOf } from "@/lib/home/units";

const L = {
  title: tr("Lighting & Sun Study", "灯光氛围与全年日照仿真", "燈光氛圍與全年日照模擬", "照明・年間日照シミュレーション"),
  moodsHeading: tr("1. One-click lighting moods", "1. 一键灯光氛围", "1. 一鍵燈光氛圍", "1. ワンクリック照明モード"),
  sunHeading: tr("2. Year-round sun path & penetration", "2. 全年日照进深与西晒模拟", "2. 全年日照進深與西斜模擬", "2. 年間日照・西日シミュレーター"),
  season: tr("Season", "节气", "節氣", "季節"),
  timeOfDay: tr("Solar time", "日照时段", "日照時段", "太陽時"),
  heatmap3d: tr("3D Lux heatmap", "3D 照度热力图", "3D 照度熱力圖", "3D 照度ヒートマップ"),
  elderlyBoost: tr("Elderly +30% Lux", "适老 +30% 照度标准", "適老 +30% 照度標準", "シニア +30% 照度基準"),
  save: tr("Save lighting", "保存光影设置", "儲存光影設定", "照明設定を保存"),
  saving: tr("Saving…", "保存中…", "儲存緊…", "保存中…"),
  saved: tr("Saved", "已保存", "已儲存", "保存済み"),
  unsaved: tr("Unsaved changes", "有未保存更改", "有未儲存更改", "未保存の変更あり"),
  failed: tr("Could not save", "保存失败", "儲存失敗", "保存できませんでした"),
  layerBoth: tr("Heatmap + Sun", "热力图 + 光斑", "熱力圖 + 光斑", "照度＋日射"),
  layerLux: tr("Lux heatmap", "照度热力图", "照度熱力圖", "照度のみ"),
  layerSun: tr("Sun penetration", "日光进深", "日光進深", "日射のみ"),
  sunAlt: tr("Altitude", "高度角", "高度角", "太陽高度"),
  sunAz: tr("Azimuth", "方位角", "方位角", "方位角"),
  sunNight: tr("Below horizon", "日落后", "日落後", "日没後"),
  northNotSet: tr("North assumed top (0°)", "朝向暂按上北（0°）", "方向暫按上北（0°）", "方位未設定（上＝北）"),
  setNorthLink: tr("Adjust compass →", "去调指北针 →", "去調指北針 →", "方位を調整 →"),
  kpiScore: tr("Lighting health", "照明健康分", "照明健康分", "照明スコア"),
  kpiPass: tr("Rooms passing", "达标房间", "達標房間", "基準適合室"),
  kpiSun: tr("Avg direct sun", "窗房日均直晒", "有窗房日均直曬", "平均直射時間"),
  kpiPower: tr("LED load", "全屋照明负荷", "全屋照明負荷", "LED合計消費"),
  statusPass: tr("Pass", "达标", "達標", "適合"),
  statusDim: tr("Too dim", "偏暗", "偏暗", "暗め"),
  statusGlare: tr("Glare risk", "防眩光", "防眩光", "グレア注意"),
  westHigh: tr("High west sun", "重度西晒", "重度西斜", "強い西日"),
  westMod: tr("Afternoon glare", "午后西晒", "午後西斜", "西日あり"),
  noWindow: tr("No window", "无外窗", "無外窗", "無窓"),
  roomsHeading: tr("3. Room-by-room Lux & sun health check", "3. 逐房照度体检与防暗角建议", "3. 逐房照度體檢與防暗角建議", "3. 部屋別の照度診断・改善提案"),
  target: tr("Target", "参考标准", "參考標準", "推奨照度"),
  uniformity: tr("Uniformity", "均匀度", "均勻度", "均斉度"),
  sunHours: tr("Direct sun", "日均直晒", "日均直曬", "直射時間"),
  sunDepth: tr("Now / Peak depth", "当前 / 最大进深", "目前 / 最大進深", "現在／最大日射"),
  kelvinLabel: tr("Color temp", "色温", "色溫", "色温度"),
  dimmerLabel: tr("Dimmer", "亮度", "亮度", "調光"),
  extraLights: tr("Extra spots", "增补筒灯", "增補筒燈", "追加スポット"),
  resetRoom: tr("Reset room", "恢复默认", "恢復預設", "リセット"),
  howCalc: tr("Calculation breakdown", "算法明细", "算法明細", "計算内訳"),
  legendDark: tr("Dark corner", "暗角", "暗角", "暗がり"),
  legendOk: tr("Optimal Lux", "舒适照度", "舒適照度", "適正照度"),
  legendBright: tr("Bright / Glare", "高亮 / 眩光", "高亮 / 眩光", "高照度・グレア"),
  legendSunPatch: tr("Direct sun patch", "阳光光斑", "陽光光斑", "直射日照エリア"),
  kelvinWarn: tr("Color temp mismatch", "色温不一致", "色溫不一致", "色温度差あり"),
};

type LayerMode = "both" | "lux" | "sun";

type Props = {
  fp: Floorplan;
  design: Design;
  catalog: Map<string, CatalogItem>;
  lang: Lang;
  locked: boolean;
  onSave: (lighting: LightingSettings) => Promise<boolean>;
  onOpenNorth?: () => void;
};

function fmtHour(h: number): string {
  const whole = Math.floor(h);
  const mins = Math.round((h - whole) * 60);
  return `${String(whole).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function cellFill(normalized: number): string {
  if (normalized < 0.35) return "#2563eb";
  if (normalized < 0.65) return "#0d9488";
  if (normalized < 0.95) return "#22c55e";
  if (normalized < 1.2) return "#f59e0b";
  return "#ef4444";
}

function LightingPlanSvg({
  fp,
  analysis,
  layer,
  selectedRoomId,
  onSelectRoom,
  lang,
}: {
  fp: Floorplan;
  analysis: ReturnType<typeof analyzeLighting>;
  layer: LayerMode;
  selectedRoomId: string | null;
  onSelectRoom: (id: string) => void;
  lang: Lang;
}) {
  const pad = 1.1;
  const minX = fp.bounds.minX - pad;
  const minZ = fp.bounds.minZ - pad;
  const w = Math.max(4, fp.bounds.maxX - fp.bounds.minX + pad * 2);
  const h = Math.max(4, fp.bounds.maxZ - fp.bounds.minZ + pad * 2);
  const cx = (fp.bounds.minX + fp.bounds.maxX) / 2;
  const cz = (fp.bounds.minZ + fp.bounds.maxZ) / 2;
  const walls = useMemo(() => wallSegments(fp), [fp]);
  const roomById = useMemo(() => new Map(analysis.rooms.map((r) => [r.roomId, r])), [analysis.rooms]);
  const sunById = useMemo(() => new Map(analysis.sunStudy.rooms.map((r) => [r.roomId, r])), [analysis.sunStudy.rooms]);
  const { sun } = analysis.sunStudy;

  // Sun direction badge on the perimeter pointing inward
  const sunRadius = Math.max(fp.bounds.maxX - fp.bounds.minX, fp.bounds.maxZ - fp.bounds.minZ) * 0.56 + 0.35;
  const sunIconX = cx - sun.rayDir2D.x * sunRadius;
  const sunIconZ = cz - sun.rayDir2D.z * sunRadius;
  const rayEndX = sunIconX + sun.rayDir2D.x * 0.72;
  const rayEndZ = sunIconZ + sun.rayDir2D.z * 0.72;

  const fontSize = Math.max(0.24, Math.min(0.36, Math.max(w, h) * 0.025));

  return (
    <svg
      className="lighting-plan-svg"
      viewBox={`${minX} ${minZ} ${w} ${h}`}
      role="img"
      aria-label={L.title[lang]}
    >
      {/* Room floor base */}
      {fp.rooms.map((room) => {
        const selected = room.id === selectedRoomId;
        const pts = room.polygon.map((p) => `${p.x},${p.z}`).join(" ");
        return (
          <polygon
            key={`floor-${room.id}`}
            points={pts}
            fill={selected ? "#f4efe4" : "#faf8f4"}
            stroke={selected ? "#3d5a40" : "#cfc7ba"}
            strokeWidth={selected ? 0.08 : 0.03}
            className="lighting-room-poly"
            onClick={() => onSelectRoom(room.id)}
          />
        );
      })}

      {/* 2D Lux illuminance heatmap cells */}
      {(layer === "both" || layer === "lux") &&
        analysis.grid.map((cell, idx) => (
          <rect
            key={`c-${idx}`}
            x={cell.x - analysis.cellSizeM / 2}
            y={cell.z - analysis.cellSizeM / 2}
            width={analysis.cellSizeM}
            height={analysis.cellSizeM}
            fill={cellFill(cell.normalized)}
            fillOpacity={layer === "lux" ? 0.42 : 0.28}
            pointerEvents="none"
          />
        ))}

      {/* Sunlight penetration floor patches */}
      {(layer === "both" || layer === "sun") &&
        analysis.sunStudy.rooms.map((rs) => {
          const patch = rs.windowHit?.sunPatchPolygon;
          if (!patch || patch.length < 3) return null;
          return (
            <polygon
              key={`sun-${rs.roomId}`}
              points={patch.map((p) => `${p.x},${p.z}`).join(" ")}
              fill={sun.sunColorHex}
              fillOpacity={0.55}
              stroke="#d97706"
              strokeWidth={0.04}
              strokeDasharray="0.14 0.08"
              pointerEvents="none"
            />
          );
        })}

      {/* Walls */}
      {walls.map((seg, i) => (
        <line
          key={`w-${i}`}
          x1={seg.a.x}
          y1={seg.a.z}
          x2={seg.b.x}
          y2={seg.b.z}
          stroke="#2d261f"
          strokeWidth={0.09}
          strokeLinecap="round"
          pointerEvents="none"
        />
      ))}

      {/* Windows highlighted in sky-blue / sunlit amber */}
      {analysis.sunStudy.rooms.map((rs) => {
        const hit = rs.windowHit;
        if (!hit) return null;
        return (
          <line
            key={`win-${rs.roomId}`}
            x1={hit.windowA.x}
            y1={hit.windowA.z}
            x2={hit.windowB.x}
            y2={hit.windowB.z}
            stroke={hit.receivingDirectSun ? "#f59e0b" : "#38bdf8"}
            strokeWidth={0.14}
            strokeLinecap="round"
            pointerEvents="none"
          />
        );
      })}

      {/* Fixture dots */}
      {analysis.rooms.flatMap((room) =>
        room.fixtures.map((f) => (
          <g key={f.id} pointerEvents="none">
            <circle
              cx={f.x}
              cy={f.z}
              r={f.source === "override_extra" ? 0.13 : 0.16}
              fill={kelvinToHex(f.kelvin)}
              stroke="#4b4034"
              strokeWidth={0.035}
            />
          </g>
        )),
      )}

      {/* Room labels + live Lux */}
      {fp.rooms.map((room) => {
        const center = roomInterior(room.polygon);
        const rep = roomById.get(room.id);
        const sunRep = sunById.get(room.id);
        if (!rep) return null;
        const badgeFill =
          rep.status === "pass" ? "#166534" : rep.status === "glare" ? "#b91c1c" : "#92400e";
        return (
          <g key={`lbl-${room.id}`} pointerEvents="none">
            <text
              x={center.x}
              y={center.z - fontSize * 0.25}
              textAnchor="middle"
              fontSize={fontSize}
              fontWeight={600}
              fill="#241c16"
              stroke="rgba(255,253,249,0.9)"
              strokeWidth={fontSize * 0.22}
              paintOrder="stroke"
            >
              {room.name[lang]}
            </text>
            <text
              x={center.x}
              y={center.z + fontSize * 0.85}
              textAnchor="middle"
              fontSize={fontSize * 0.86}
              fontWeight={700}
              fill={badgeFill}
              stroke="rgba(255,253,249,0.92)"
              strokeWidth={fontSize * 0.2}
              paintOrder="stroke"
            >
              {rep.avgLux} lx{sunRep?.westSunSeverity === "high" ? " ☀!" : ""}
            </text>
          </g>
        );
      })}

      {/* Sun position orb + ray arrow */}
      {sun.isDaylight && (
        <g pointerEvents="none">
          <line
            x1={sunIconX}
            y1={sunIconZ}
            x2={rayEndX}
            y2={rayEndZ}
            stroke="#d97706"
            strokeWidth={0.07}
            strokeLinecap="round"
          />
          <circle
            cx={sunIconX}
            cy={sunIconZ}
            r={0.32}
            fill={sun.sunColorHex}
            stroke="#d97706"
            strokeWidth={0.06}
          />
        </g>
      )}
    </svg>
  );
}

export function LightingPanel({ fp, design, catalog, lang, locked, onSave, onOpenNorth }: Props) {
  const initialSettings = useMemo(
    () => design.lighting ?? defaultLightingSettings(design.household),
    [design.lighting, design.household],
  );
  const [draft, setDraft] = useState<LightingSettings>(initialSettings);
  const [layer, setLayer] = useState<LayerMode>("both");
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(() => fp.rooms[0]?.id ?? null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "failed">("idle");

  useEffect(() => {
    setDraft(design.lighting ?? defaultLightingSettings(design.household));
  }, [design.id, design.lighting, design.household]);

  useEffect(() => {
    if (selectedRoomId && !fp.rooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId(fp.rooms[0]?.id ?? null);
    }
  }, [fp.rooms, selectedRoomId]);

  const elecPlan = useMemo(
    () =>
      electricalPlan({
        fp,
        placements: design.placements,
        utilityPoints: design.utilityPoints,
        settings: design.electric,
        market: design.market,
        lookup: (id) => catalog.get(id),
      }),
    [fp, design.placements, design.utilityPoints, design.electric, design.market, catalog],
  );

  const units = unitsOf(design);

  const analysis = useMemo(
    () =>
      analyzeLighting({
        fp,
        market: design.market,
        settings: draft,
        northDeg: design.north,
        household: design.household,
        finishes: design.finishes,
        placements: design.placements,
        lookup: (id) => catalog.get(id),
        elecPlan,
        ceilingH: design.electric?.ceilingH,
        units,
      }),
    [fp, design.market, draft, design.north, design.household, design.finishes, design.placements, catalog, elecPlan, design.electric?.ceilingH, units],
  );

  const dirty = JSON.stringify(draft) !== JSON.stringify(design.lighting ?? defaultLightingSettings(design.household));

  function updateDraft(next: LightingSettings) {
    setDraft(next);
    setSaveState("idle");
  }

  function pickMood(mood: LightingMood) {
    const preset = LIGHTING_PRESETS[mood];
    updateDraft({
      ...draft,
      mood,
      hour: preset.recommendedHour,
      ...(mood === "elderly_bright" ? { elderlyBoost: true } : {}),
    });
  }

  function updateRoomOverride(roomId: string, patch: { kelvin?: number; dimmer?: number; extraFixtures?: number } | null) {
    const cur = { ...(draft.roomOverrides ?? {}) };
    if (patch === null) {
      delete cur[roomId];
    } else {
      cur[roomId] = { ...(cur[roomId] ?? {}), ...patch };
    }
    updateDraft({
      ...draft,
      roomOverrides: Object.keys(cur).length ? cur : undefined,
    });
  }

  async function handleSave() {
    if (locked || saveState === "saving") return;
    setSaveState("saving");
    const ok = await onSave(draft);
    setSaveState(ok ? "saved" : "failed");
  }

  const sunByRoom = useMemo(
    () => new Map<string, RoomSunReport>(analysis.sunStudy.rooms.map((r) => [r.roomId, r])),
    [analysis.sunStudy.rooms],
  );

  const { sun, marketProfile } = analysis.sunStudy;
  const hemiStr = marketProfile.latitude < 0 ? `${Math.abs(marketProfile.latitude)}°S` : `${marketProfile.latitude}°N`;

  return (
    <div className="lighting-panel">
      {/* Header toolbar */}
      <div className="soft-card lighting-toolbar">
        <div className="row-between">
          <div>
            <h3 className="serif">{L.title[lang]}</h3>
            <p className="muted tiny">{analysis.explain[lang]}</p>
          </div>
          <div className="lighting-save-bar">
            {dirty && <span className="muted tiny">{L.unsaved[lang]}</span>}
            {saveState === "saved" && !dirty && <span className="chip ok">{L.saved[lang]} ✓</span>}
            {saveState === "failed" && <span className="chip risk">{L.failed[lang]}</span>}
            <button
              type="button"
              className="btn-pill primary small"
              disabled={locked || saveState === "saving"}
              onClick={() => void handleSave()}
            >
              {saveState === "saving" ? L.saving[lang] : L.save[lang]}
            </button>
          </div>
        </div>

        {/* KPI summary bar */}
        <div className="lighting-kpis">
          <div className="lighting-kpi">
            <small>{L.kpiScore[lang]}</small>
            <b>{analysis.overallScore}/100</b>
          </div>
          <div className="lighting-kpi">
            <small>{L.kpiPass[lang]}</small>
            <b>{analysis.passCount}/{analysis.rooms.length}</b>
          </div>
          <div className="lighting-kpi">
            <small>{L.kpiSun[lang]}</small>
            <b>{analysis.sunStudy.avgDailySunHours} h</b>
          </div>
          <div className="lighting-kpi">
            <small>{L.kpiPower[lang]}</small>
            <b>{analysis.totalLightingWatts} W</b>
          </div>
        </div>
      </div>

      {/* 1. Five one-click C-end lighting mood cards */}
      <div className="soft-card lighting-section">
        <div className="row-between">
          <h4>{L.moodsHeading[lang]}</h4>
          <div className="lighting-toggles">
            <label className="tiling-check tiny">
              <input
                type="checkbox"
                checked={!!draft.showHeatmap}
                disabled={locked}
                onChange={(e) => updateDraft({ ...draft, showHeatmap: e.target.checked })}
              />
              <span>{L.heatmap3d[lang]}</span>
            </label>
            <label className="tiling-check tiny">
              <input
                type="checkbox"
                checked={analysis.elderlyActive}
                disabled={locked}
                onChange={(e) => updateDraft({ ...draft, elderlyBoost: e.target.checked })}
              />
              <span>{L.elderlyBoost[lang]}</span>
            </label>
          </div>
        </div>
        <div className="lighting-mood-grid">
          {LIGHTING_PRESET_LIST.map((preset) => {
            const active = draft.mood === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`lighting-mood-card${active ? " active" : ""}`}
                aria-pressed={active}
                disabled={locked}
                onClick={() => pickMood(preset.id)}
              >
                <div className="lighting-mood-head">
                  <i className="lighting-swatch" style={{ background: preset.interiorColorHex }} />
                  <b>{preset.name[lang]}</b>
                  <span className="lighting-k-tag">{preset.kelvin}K</span>
                </div>
                <p className="muted tiny">{preset.blurb[lang]}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Season + Time-of-day Sun Study & 2D SVG Heatmap/Sun-Patch Preview */}
      <div className="soft-card lighting-section">
        <div className="row-between">
          <h4>{L.sunHeading[lang]}</h4>
          <span className="muted tiny">
            {marketProfile.code} ({hemiStr}) ·{" "}
            {analysis.sunStudy.northSet ? northText(design.north, lang) : L.northNotSet[lang]}
            {onOpenNorth && (
              <>
                {" "}
                <button type="button" className="lighting-link-btn" onClick={onOpenNorth}>
                  {L.setNorthLink[lang]}
                </button>
              </>
            )}
          </span>
        </div>

        <div className="lighting-sun-controls">
          <div className="lighting-season-pills" role="group" aria-label={L.season[lang]}>
            {SEASONS.map((s: Season) => (
              <button
                key={s}
                type="button"
                className={`scope-chip${draft.season === s ? " active" : ""}`}
                aria-pressed={draft.season === s}
                disabled={locked}
                onClick={() => updateDraft({ ...draft, season: s })}
              >
                {SEASON_LABEL[s][lang]}
              </button>
            ))}
          </div>

          <div className="lighting-hour-wrap">
            <label className="lighting-hour-label">
              <span>{L.timeOfDay[lang]}</span>
              <b>{fmtHour(draft.hour)}</b>
              <small className="muted">
                {sun.isDaylight
                  ? `${L.sunAlt[lang]} ${sun.altitudeDeg}° · ${L.sunAz[lang]} ${sun.azimuthDeg}°`
                  : L.sunNight[lang]}
              </small>
            </label>
            <input
              type="range"
              min={6}
              max={20}
              step={0.5}
              value={draft.hour}
              disabled={locked}
              onChange={(e) => updateDraft({ ...draft, hour: Number(e.target.value) })}
            />
            <div className="lighting-hour-quick">
              {[8, 10, 12, 15, 17, 19].map((h) => (
                <button
                  key={h}
                  type="button"
                  className={`scope-chip${draft.hour === h ? " active" : ""}`}
                  disabled={locked}
                  onClick={() => updateDraft({ ...draft, hour: h })}
                >
                  {fmtHour(h)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Interactive 2D SVG preview */}
        <div className="lighting-svg-wrap">
          <div className="lighting-layer-bar">
            {(
              [
                ["both", L.layerBoth],
                ["lux", L.layerLux],
                ["sun", L.layerSun],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`scope-chip${layer === mode ? " active" : ""}`}
                aria-pressed={layer === mode}
                onClick={() => setLayer(mode)}
              >
                {label[lang]}
              </button>
            ))}
            <span className="lighting-legend tiny muted">
              <span><i style={{ background: "#2563eb" }} />{L.legendDark[lang]}</span>
              <span><i style={{ background: "#22c55e" }} />{L.legendOk[lang]}</span>
              <span><i style={{ background: "#ef4444" }} />{L.legendBright[lang]}</span>
              <span><i style={{ background: "#f59e0b" }} />{L.legendSunPatch[lang]}</span>
            </span>
          </div>
          <LightingPlanSvg
            fp={fp}
            analysis={analysis}
            layer={layer}
            selectedRoomId={selectedRoomId}
            onSelectRoom={setSelectedRoomId}
            lang={lang}
          />
          <p className="muted tiny">{analysis.sunStudy.summary[lang]}</p>
        </div>
      </div>

      {/* 3. Per-room Lux & Sun Health Cards */}
      <div className="soft-card lighting-section">
        <div className="row-between">
          <h4>{L.roomsHeading[lang]}</h4>
          {!analysis.kelvinConsistent && (
            <span className="chip warn">{L.kelvinWarn[lang]} ({analysis.kelvinSpreadK}K)</span>
          )}
        </div>
        <div className="lighting-room-grid">
          {analysis.rooms.map((rep: RoomIlluminanceReport) => {
            const sunRep = sunByRoom.get(rep.roomId);
            const ov = draft.roomOverrides?.[rep.roomId];
            const selected = rep.roomId === selectedRoomId;
            const statusTone = rep.status === "pass" ? "ok" : rep.status === "glare" ? "risk" : "warn";
            const statusText =
              rep.status === "pass"
                ? L.statusPass[lang]
                : rep.status === "glare"
                ? L.statusGlare[lang]
                : L.statusDim[lang];

            return (
              <div
                key={rep.roomId}
                className={`lighting-room-card${selected ? " selected" : ""}`}
                onClick={() => setSelectedRoomId(rep.roomId)}
              >
                <div className="row-between">
                  <div>
                    <b>{rep.roomName[lang]}</b>{" "}
                    <small className="muted">{fmtArea(rep.areaM2, units)}</small>
                  </div>
                  <div className="lighting-badges">
                    <span className={`chip ${statusTone}`}>{statusText}</span>
                    {sunRep?.westSunSeverity === "high" && (
                      <span className="chip risk">☀ {L.westHigh[lang]}</span>
                    )}
                    {sunRep?.westSunSeverity === "moderate" && (
                      <span className="chip warn">☀ {L.westMod[lang]}</span>
                    )}
                    {!sunRep?.hasWindow && <span className="chip">{L.noWindow[lang]}</span>}
                  </div>
                </div>

                <div className="lighting-metrics">
                  <div>
                    <small>{L.target[lang]}</small>
                    <b>
                      {rep.avgLux} lx <span className="muted tiny">({rep.targetMinLux}–{rep.targetMaxLux})</span>
                    </b>
                  </div>
                  <div>
                    <small>{L.uniformity[lang]}</small>
                    <b>{rep.uniformityRatio}</b>
                  </div>
                  <div>
                    <small>{L.sunHours[lang]}</small>
                    <b>
                      {sunRep?.hasWindow ? `${sunRep.dailyDirectSunHours}h` : "—"}
                      {sunRep?.windowHit ? (
                        <span className="muted tiny"> · {CARDINAL_LABEL[sunRep.windowHit.facingCardinal][lang]}</span>
                      ) : null}
                    </b>
                  </div>
                  <div>
                    <small>{L.sunDepth[lang]}</small>
                    <b>
                      {sunRep?.hasWindow
                        ? `${fmtRoomLen(sunRep.windowHit?.penetrationDepthM ?? 0, units)} / ${fmtRoomLen(sunRep.maxPenetrationM, units)}`
                        : "—"}
                    </b>
                  </div>
                </div>

                {/* Per-room interactive tuning controls */}
                <div className="lighting-room-controls" onClick={(e) => e.stopPropagation()}>
                  <label className="tiny">
                    {L.kelvinLabel[lang]}
                    <select
                      value={ov?.kelvin ?? analysis.preset.kelvin}
                      disabled={locked}
                      onChange={(e) => updateRoomOverride(rep.roomId, { kelvin: Number(e.target.value) })}
                    >
                      {[2700, 3000, 3500, 4000, 4500, 5000].map((k) => (
                        <option key={k} value={k}>
                          {k}K
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="tiny">
                    {L.extraLights[lang]}
                    <select
                      value={ov?.extraFixtures ?? 0}
                      disabled={locked}
                      onChange={(e) => updateRoomOverride(rep.roomId, { extraFixtures: Number(e.target.value) })}
                    >
                      {[0, 1, 2, 3, 4, 6].map((n) => (
                        <option key={n} value={n}>
                          +{n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="tiny">
                    {L.dimmerLabel[lang]} {Math.round((ov?.dimmer ?? 1) * 100)}%
                    <input
                      type="range"
                      min={0.4}
                      max={1.4}
                      step={0.1}
                      value={ov?.dimmer ?? 1}
                      disabled={locked}
                      onChange={(e) => updateRoomOverride(rep.roomId, { dimmer: Number(e.target.value) })}
                    />
                  </label>
                  {ov && (
                    <button
                      type="button"
                      className="lighting-link-btn tiny"
                      disabled={locked}
                      onClick={() => updateRoomOverride(rep.roomId, null)}
                    >
                      {L.resetRoom[lang]}
                    </button>
                  )}
                </div>

                {rep.suggestions.length > 0 && (
                  <ul className="lighting-tips">
                    {rep.suggestions.map((s, idx) => (
                      <li key={idx}>{s[lang]}</li>
                    ))}
                  </ul>
                )}

                <details className="tiling-explain tiny">
                  <summary>{L.howCalc[lang]}</summary>
                  <p className="muted">{rep.explain[lang]}</p>
                  {sunRep && <p className="muted">{sunRep.explain[lang]}</p>}
                </details>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
