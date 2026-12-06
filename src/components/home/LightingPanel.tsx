"use client";

// Stage 6: C-end Lighting Simulation & Year-Round Sun Study panel.
// 5 one-click lighting mood cards, season + time-of-day sun-study slider, interactive 2D SVG Lux heatmap & sunlight
// penetration preview, per-room Lux health cards with pass/dim/glare badges & west-sun alerts, 4 languages + metric/imperial.
import { useEffect, useMemo, useRef, useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import { electricalPlan } from "@/lib/home/electric/plan";
import { roomInterior, wallSegments } from "@/lib/home/geometry";
import {
  CARDINAL_LABEL,
  CUSTOM_LIGHT_BEAM_ANGLES,
  CUSTOM_LIGHT_CATALOG,
  CUSTOM_LIGHT_CUTOUTS,
  CUSTOM_LIGHT_GROUPS,
  CUSTOM_LIGHT_KELVINS,
  CUSTOM_LIGHT_KINDS,
  CUTOUT_LABEL,
  LIGHTING_PRESET_LIST,
  LIGHTING_PRESETS,
  LIGHT_GROUP_LABEL,
  SEASONS,
  SEASON_LABEL,
  addCustomLight,
  analyzeLighting,
  buildLightingCutoutBom,
  buildLightingCutoutHandoverHtml,
  createCustomLight,
  defaultLightingSettings,
  generateNoMainLightPlan,
  generateWallWashArray,
  kelvinToHex,
  removeCustomLight,
  updateCustomLight,
  type CustomLightBeamAngle,
  type CustomLightCutout,
  type CustomLightFixture,
  type CustomLightGroup,
  type CustomLightKind,
  type LightingMood,
  type LightingSettings,
  type RoomIlluminanceReport,
  type RoomSunReport,
  type Season,
} from "@/lib/home/lighting";
import { northText } from "@/lib/home/north";
import type { CatalogItem, Design, Floorplan, Lang } from "@/lib/home/types";
import { fmtArea, fmtRoomLen, unitsOf } from "@/lib/home/units";
import { CollapsibleAdvanced, MetricStrip, PanelHeader, type PanelStatus } from "./PanelPrimitives";

const L = {
  title: tr("Lighting & Sun Study", "灯光氛围与全年日照仿真", "燈光氛圍與全年日照模擬", "照明・年間日照シミュレーション"),
  moodsHeading: tr("One-click lighting moods", "一键灯光氛围", "一鍵燈光氛圍", "ワンクリック照明モード"),
  sunHeading: tr("Year-round sun path & penetration", "全年日照进深与西晒模拟", "全年日照進深與西斜模擬", "年間日照・西日シミュレーター"),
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
  roomsHeading: tr("Room-by-room Lux & sun health check", "逐房照度体检与防暗角建议", "逐房照度體檢與防暗角建議", "部屋別の照度診断・改善提案"),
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
  // Item #169: Free Ceiling Lighting Editor + Day/Night IES Wall-Wash + Cutout Sheet
  dayNatural: tr("Daylight Natural", "白天自然光", "白天自然光", "昼間自然光"),
  nightLights: tr("Night Lights On", "夜间开灯氛围", "夜間開燈氛圍", "夜間点灯モード"),
  freeLightMode: tr("Free 3D Placement", "3D 自由布灯", "3D 自由佈燈", "3D自由配置"),
  editorTitle: tr("Ceiling Free Lighting & IES Wall-Wash", "天花板自由布灯 & 昼夜 IES 洗墙光斑", "天花板自由佈燈 & 晝夜 IES 洗牆光斑", "天井自由照明＆IES壁面ウォッシュ"),
  noMainLightBtn: tr("One-Click No-Main-Light", "一键无主灯方案", "一鍵無主燈方案", "ワンクリック無主灯プラン"),
  wallWashArray: tr("Wall-Wash Array (300mm off wall)", "沿墙等距洗墙射灯阵列（离墙300mm）", "沿牆等距洗牆射燈陣列（離牆300mm）", "壁面等間隔スポット配列（壁300mm）"),
  allRooms: tr("Whole home", "全屋空间", "全屋空間", "家全体"),
  clearRoomLights: tr("Clear room", "清空当前房", "清空當前房", "この部屋をクリア"),
  cutoutTitle: tr("Fixture Cutout Aperture (55/75mm) & Procurement Sheet", "《灯具开孔径 (55/75mm) 与采购清单》", "《燈具開孔徑 (55/75mm) 與採購清單》", "照明器具・埋込穴径（55/75mm）調達リスト"),
  exportCutout: tr("Export / Print Carpenter Cutout Sheet", "导出 / 打印木工开孔交底单", "匯出 / 列印木工開孔交底單", "大工用開口図リストを出力・印刷"),
  selectedLight: tr("Selected Fixture", "当前选中灯具参数", "當前選中燈具參數", "選択中の照明器具"),
  beamAngle: tr("Beam angle", "光束角", "光束角", "配光角"),
  cutoutSpec: tr("Cutout", "开孔规格", "開孔規格", "埋込穴"),
  switchGroup: tr("Switch group", "开关分组", "開關分組", "スイッチ回路"),
  deleteLight: tr("Remove light", "删除该灯", "刪除該燈", "削除"),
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
  onPreview?: (lighting: LightingSettings) => void;
  /** Item #169: Synced 3D light selection & free-placement state with Studio/Scene3D. */
  externalLighting?: LightingSettings | null;
  selectedLightId?: string | null;
  onSelectLight?: (id: string | null) => void;
  freePlaceActive?: boolean;
  onToggleFreePlace?: (active: boolean) => void;
  activePlaceKind?: CustomLightKind;
  onActivePlaceKindChange?: (kind: CustomLightKind) => void;
};

function fmtHour(h: number): string {
  const whole = Math.floor(h);
  const mins = Math.round((h - whole) * 60);
  return `${String(whole).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function cellFill(normalized: number): string {
  if (normalized < 0.35) return "#3B82F6";
  if (normalized < 0.65) return "#0EA5E9";
  if (normalized < 0.95) return "#059669";
  if (normalized < 1.2) return "#D97706";
  return "#DC2626";
}

function LightingPlanSvg({
  fp,
  analysis,
  layer,
  selectedRoomId,
  onSelectRoom,
  customLights,
  selectedLightId,
  onSelectLight,
  lang,
}: {
  fp: Floorplan;
  analysis: ReturnType<typeof analyzeLighting>;
  layer: LayerMode;
  selectedRoomId: string | null;
  onSelectRoom: (id: string) => void;
  customLights: CustomLightFixture[];
  selectedLightId?: string | null;
  onSelectLight?: (id: string | null) => void;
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
            fill={selected ? "#EFF6FF" : "#F8FAFC"}
            stroke={selected ? "#2563EB" : "#CBD5E1"}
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

      {/* Fixture dots (custom lights clickable with distinct architectural symbols; fallback to analysis dots) */}
      {customLights.length > 0
        ? customLights.map((l) => {
            const isSel = l.id === selectedLightId;
            const fill = l.enabled === false ? "#94a3b8" : kelvinToHex(l.kelvin);
            const rot = l.rotDeg ?? 0;
            return (
              <g
                key={l.id}
                style={{ cursor: "pointer" }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectRoom(l.roomId);
                  onSelectLight?.(l.id);
                }}
              >
                {l.kind === "linear" ? (
                  <g transform={`translate(${l.x} ${l.z}) rotate(${rot})`}>
                    <rect
                      x={-((l.lengthM ?? 1.6) / 2)}
                      y={-0.06}
                      width={l.lengthM ?? 1.6}
                      height={0.12}
                      rx={0.04}
                      fill={fill}
                      stroke={isSel ? "#2563EB" : "#1e293b"}
                      strokeWidth={isSel ? 0.06 : 0.03}
                    />
                  </g>
                ) : l.kind === "yuba" ? (
                  <g transform={`translate(${l.x} ${l.z}) rotate(${rot})`}>
                    <rect
                      x={-0.28}
                      y={-0.14}
                      width={0.56}
                      height={0.28}
                      rx={0.04}
                      fill={fill}
                      stroke={isSel ? "#2563EB" : "#334155"}
                      strokeWidth={isSel ? 0.06 : 0.035}
                    />
                  </g>
                ) : (
                  <circle
                    cx={l.x}
                    cy={l.z}
                    r={l.kind === "pendant" ? 0.2 : l.kind === "spotlight" ? 0.14 : 0.15}
                    fill={fill}
                    stroke={isSel ? "#2563EB" : l.kind === "spotlight" ? "#b45309" : "#334155"}
                    strokeWidth={isSel ? 0.065 : 0.038}
                  />
                )}
              </g>
            );
          })
        : analysis.rooms.flatMap((room) =>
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
              fill="#0F172A"
              stroke="rgba(255,255,255,0.92)"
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

export function LightingPanel({
  fp,
  design,
  catalog,
  lang,
  locked,
  onSave,
  onOpenNorth,
  onPreview,
  externalLighting,
  selectedLightId: controlledLightId,
  onSelectLight,
  freePlaceActive = false,
  onToggleFreePlace,
  activePlaceKind: controlledPlaceKind,
  onActivePlaceKindChange,
}: Props) {
  const initialSettings = useMemo(
    () => externalLighting ?? design.lighting ?? defaultLightingSettings(design.household),
    [externalLighting, design.lighting, design.household],
  );
  const [draft, setDraft] = useState<LightingSettings>(initialSettings);
  const [layer, setLayer] = useState<LayerMode>("both");
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(() => fp.rooms[0]?.id ?? null);
  const [localSelectedLightId, setLocalSelectedLightId] = useState<string | null>(null);
  const [localPlaceKind, setLocalPlaceKind] = useState<CustomLightKind>("spotlight");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "failed">("idle");

  const selectedLightId = controlledLightId !== undefined ? controlledLightId : localSelectedLightId;
  const setSelectedLightId = (id: string | null) => {
    setLocalSelectedLightId(id);
    onSelectLight?.(id);
  };
  const activePlaceKind = controlledPlaceKind ?? localPlaceKind;
  const setActivePlaceKind = (kind: CustomLightKind) => {
    setLocalPlaceKind(kind);
    onActivePlaceKindChange?.(kind);
  };

  // Track keys emitted by this panel so parent preview echoes never overwrite rapid user clicks
  const emittedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setDraft(design.lighting ?? defaultLightingSettings(design.household));
  }, [design.id, design.lighting, design.household]);

  // Sync genuinely external updates (e.g. clicking 3D Day/Night button or 3D click-to-place light) into panel draft
  const extKey = externalLighting ? JSON.stringify(externalLighting) : "";
  useEffect(() => {
    if (!externalLighting || !extKey) return;
    if (emittedKeysRef.current.has(extKey)) return;
    setDraft((prev) => (JSON.stringify(prev) === extKey ? prev : externalLighting));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extKey]);

  useEffect(() => {
    const key = JSON.stringify(draft);
    if (emittedKeysRef.current.size > 32) {
      emittedKeysRef.current.clear();
    }
    emittedKeysRef.current.add(key);
    onPreview?.(draft);
  }, [draft, onPreview]);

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

  const customLights = useMemo(() => draft.customLights ?? [], [draft.customLights]);
  const cutoutBom = useMemo(() => buildLightingCutoutBom(customLights, fp), [customLights, fp]);
  const selectedLight = useMemo(
    () => customLights.find((l) => l.id === selectedLightId) ?? null,
    [customLights, selectedLightId],
  );
  const isNight = draft.nightMode === true;

  function toggleDayNight(nextNight?: boolean) {
    const target = nextNight !== undefined ? nextNight : !isNight;
    updateDraft({
      ...draft,
      nightMode: target,
      ...(target && draft.mood === "daylight" ? { mood: "warm_home", hour: 20 } : !target && draft.hour >= 19.5 ? { mood: "daylight", hour: 11 } : {}),
    });
  }

  function applyNoMainLight(targetRoom: string | "all") {
    const generated = generateNoMainLightPlan(fp, targetRoom === "all" ? "all" : targetRoom);
    const nextLights =
      targetRoom === "all"
        ? generated
        : [...customLights.filter((l) => l.roomId !== targetRoom), ...generated];
    updateDraft({
      ...draft,
      customLights: nextLights,
    });
    if (generated[0]) setSelectedLightId(generated[0].id);
  }

  function applyWallWashArray(count: 2 | 3 | 4 | 5) {
    const targetRoomId = selectedRoomId ?? fp.rooms[0]?.id;
    if (!targetRoomId) return;
    const spots = generateWallWashArray(fp, targetRoomId, count, {
      kelvin: 3000,
      beamAngleDeg: 24,
      cutoutMm: "75mm",
    });
    const kept = customLights.filter((l) => !(l.roomId === targetRoomId && l.kind === "spotlight"));
    updateDraft({
      ...draft,
      customLights: [...kept, ...spots],
    });
    if (spots[0]) setSelectedLightId(spots[0].id);
  }

  function addSingleLight(kind: CustomLightKind) {
    const room = fp.rooms.find((r) => r.id === selectedRoomId) ?? fp.rooms[0];
    if (!room) return;
    const ctr = roomInterior(room.polygon);
    const sameRoomCount = customLights.filter((l) => l.roomId === room.id).length;
    const jitter = (sameRoomCount % 5) * 0.28 - 0.56;
    const light = createCustomLight(kind, room.id, { x: ctr.x + jitter * 0.6, z: ctr.z + jitter * 0.4 });
    updateDraft({
      ...draft,
      customLights: addCustomLight(customLights, light),
    });
    setSelectedLightId(light.id);
    setActivePlaceKind(kind);
  }

  function patchSelectedLight(patch: Partial<Omit<CustomLightFixture, "id">>) {
    if (!selectedLight) return;
    updateDraft({
      ...draft,
      customLights: updateCustomLight(customLights, selectedLight.id, patch),
    });
  }

  function deleteSelectedLight() {
    if (!selectedLight) return;
    const next = removeCustomLight(customLights, selectedLight.id);
    updateDraft({
      ...draft,
      customLights: next.length ? next : undefined,
    });
    setSelectedLightId(next[0]?.id ?? null);
  }

  function exportCutoutSheet() {
    const html = buildLightingCutoutHandoverHtml(cutoutBom, design.title || fp.name["zh-Hans"]);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lighting-cutout-sheet-${design.id}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const sunByRoom = useMemo(
    () => new Map<string, RoomSunReport>(analysis.sunStudy.rooms.map((r) => [r.roomId, r])),
    [analysis.sunStudy.rooms],
  );

  const { sun, marketProfile } = analysis.sunStudy;
  const hemiStr = marketProfile.latitude < 0 ? `${Math.abs(marketProfile.latitude)}°S` : `${marketProfile.latitude}°N`;

  const lightStatus: PanelStatus =
    saveState === "saving" ? "saving" : saveState === "saved" && !dirty ? "saved" : saveState === "failed" ? "error" : dirty ? "unsaved" : "idle";

  return (
    <div className="lighting-panel">
      {/* Header toolbar */}
      <div className="soft-card lighting-toolbar">
        <PanelHeader
          title={L.title[lang]}
          subtitle={analysis.explain[lang]}
          status={lightStatus}
          lang={lang}
          actions={
            <div className="lighting-save-bar">
              <button
                type="button"
                className="btn-pill primary small"
                disabled={locked || saveState === "saving"}
                onClick={() => void handleSave()}
              >
                {saveState === "saving" ? L.saving[lang] : L.save[lang]}
              </button>
            </div>
          }
        />

        {/* Item #169: Prominent Day Natural Light <-> Night Lights-On Switch + Free 3D Placement */}
        <div className="lighting-daynight-bar" data-testid="lighting-daynight-bar">
          <button
            type="button"
            className={`btn-pill small ${isNight ? "primary" : "ghost"}`}
            aria-pressed={isNight}
            disabled={locked}
            data-testid="lighting-day-night-btn"
            onClick={() => toggleDayNight()}
          >
            {isNight ? `🌙 ${L.nightLights[lang]} ⇄ ☀️ ${L.dayNatural[lang]}` : `☀️ ${L.dayNatural[lang]} ⇄ 🌙 ${L.nightLights[lang]}`}
          </button>
          {onToggleFreePlace && (
            <button
              type="button"
              className={`btn-pill small ${freePlaceActive ? "primary" : "ghost"}`}
              aria-pressed={freePlaceActive}
              disabled={locked}
              data-testid="lighting-free-place-btn"
              onClick={() => onToggleFreePlace(!freePlaceActive)}
            >
              💡 {L.freeLightMode[lang]}
            </button>
          )}
        </div>

        {/* KPI summary bar */}
        <MetricStrip
          items={[
            { label: L.kpiScore[lang], value: `${analysis.overallScore}/100`, tone: analysis.overallScore >= 80 ? "ok" : "warn" },
            { label: L.kpiPass[lang], value: `${analysis.passCount}/${analysis.rooms.length}` },
            { label: L.kpiSun[lang], value: `${analysis.sunStudy.avgDailySunHours} h` },
            { label: L.kpiPower[lang], value: `${analysis.totalLightingWatts} W` },
          ]}
        />
      </div>

      {/* 0. Item #169: Free Ceiling Lighting Layout Editor & IES Wall-Wash Array */}
      <div className="soft-card lighting-section" data-testid="lighting-custom-editor">
        <div className="row-between">
          <div>
            <h4>{L.editorTitle[lang]}</h4>
            <p className="muted tiny" style={{ margin: "2px 0 0" }}>
              {lang === "en"
                ? "Place 6 fixture types freely, generate 300mm wall-wash scalloped arrays, and switch Night Mode to inspect IES light cones."
                : "6 类专业灯具自由增删与色温/光束角微调，离墙 300mm 自动投射弧形「小山丘」洗墙光斑。"}
            </p>
          </div>
          <select
            className="lighting-room-select"
            aria-label={L.allRooms[lang]}
            value={selectedRoomId ?? fp.rooms[0]?.id ?? ""}
            onChange={(e) => setSelectedRoomId(e.target.value)}
            data-testid="lighting-editor-room-select"
          >
            {fp.rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name[lang]}
              </option>
            ))}
          </select>
        </div>

        {/* One-click No-Main-Light & Wall-Wash Array controls */}
        <div className="lighting-smart-actions">
          <button
            type="button"
            className="btn-pill primary small"
            disabled={locked}
            data-testid="lighting-no-main-btn"
            onClick={() => applyNoMainLight("all")}
          >
            ✨ {L.noMainLightBtn[lang]} ({L.allRooms[lang]})
          </button>
          <button
            type="button"
            className="btn-pill ghost small"
            disabled={locked}
            data-testid="lighting-no-main-room-btn"
            onClick={() => applyNoMainLight(selectedRoomId ?? fp.rooms[0]?.id ?? "all")}
          >
            ✨ {lang === "en" ? "Room No-Main" : "当前房无主灯"}
          </button>
          {customLights.some((l) => l.roomId === selectedRoomId) && (
            <button
              type="button"
              className="btn-pill ghost small"
              disabled={locked}
              onClick={() => {
                const next = customLights.filter((l) => l.roomId !== selectedRoomId);
                updateDraft({ ...draft, customLights: next.length ? next : undefined });
                setSelectedLightId(null);
              }}
            >
              {L.clearRoomLights[lang]}
            </button>
          )}
        </div>

        {/* Wall-Wash Spotlight Array (2/3/4/5) */}
        <div className="lighting-array-row">
          <span className="tiny muted">{L.wallWashArray[lang]}</span>
          <div className="lighting-array-btns">
            {([2, 3, 4, 5] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                className="scope-chip"
                disabled={locked}
                data-testid={`lighting-array-${cnt}`}
                onClick={() => applyWallWashArray(cnt)}
              >
                {cnt} {lang === "en" ? "spots" : "盏"}
              </button>
            ))}
          </div>
        </div>

        {/* 6 Core Fixture Palette */}
        <div className="lighting-kind-grid" data-testid="lighting-kind-palette">
          {CUSTOM_LIGHT_KINDS.map((kind) => {
            const entry = CUSTOM_LIGHT_CATALOG[kind];
            const isBrush = activePlaceKind === kind;
            return (
              <button
                key={kind}
                type="button"
                className={`lighting-kind-card${isBrush ? " active" : ""}`}
                disabled={locked}
                data-testid={`add-light-${kind}`}
                onClick={() => addSingleLight(kind)}
              >
                <div className="row-between">
                  <b>+ {entry.shortLabel[lang]}</b>
                  <span className="lighting-k-tag">{CUTOUT_LABEL[entry.defaultCutoutMm][lang]}</span>
                </div>
                <small className="muted tiny">{entry.defaultWatts}W · {entry.defaultKelvin}K · {entry.defaultBeamAngleDeg}°</small>
              </button>
            );
          })}
        </div>

        {/* Selected Custom Light Inspector */}
        {selectedLight && (
          <div className="lighting-inspector-card" data-testid="lighting-selected-inspector">
            <div className="row-between">
              <div>
                <b>{L.selectedLight[lang]}: {CUSTOM_LIGHT_CATALOG[selectedLight.kind].shortLabel[lang]}</b>
                <small className="muted" style={{ marginLeft: 8 }}>
                  ({selectedLight.x}m, {selectedLight.z}m)
                </small>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="scope-chip"
                  disabled={locked}
                  onClick={() => patchSelectedLight({ enabled: selectedLight.enabled === false })}
                >
                  {selectedLight.enabled === false ? (lang === "en" ? "OFF" : "已关") : (lang === "en" ? "ON" : "已开")}
                </button>
                <button
                  type="button"
                  className="btn-pill ghost small danger"
                  disabled={locked}
                  data-testid="lighting-delete-selected-btn"
                  onClick={deleteSelectedLight}
                >
                  {L.deleteLight[lang]}
                </button>
              </div>
            </div>

            <div className="lighting-inspector-grid">
              <label className="tiny">
                {L.kelvinLabel[lang]}
                <select
                  value={selectedLight.kelvin}
                  disabled={locked}
                  data-testid="light-edit-kelvin"
                  onChange={(e) => patchSelectedLight({ kelvin: Number(e.target.value) })}
                >
                  {CUSTOM_LIGHT_KELVINS.map((k) => (
                    <option key={k} value={k}>{k}K</option>
                  ))}
                </select>
              </label>
              <label className="tiny">
                {L.beamAngle[lang]}
                <select
                  value={selectedLight.beamAngleDeg}
                  disabled={locked}
                  data-testid="light-edit-beam"
                  onChange={(e) => patchSelectedLight({ beamAngleDeg: Number(e.target.value) as CustomLightBeamAngle })}
                >
                  {CUSTOM_LIGHT_BEAM_ANGLES.map((deg) => (
                    <option key={deg} value={deg}>{deg}°</option>
                  ))}
                </select>
              </label>
              <label className="tiny">
                {L.cutoutSpec[lang]}
                <select
                  value={selectedLight.cutoutMm}
                  disabled={locked}
                  data-testid="light-edit-cutout"
                  onChange={(e) => patchSelectedLight({ cutoutMm: e.target.value as CustomLightCutout })}
                >
                  {CUSTOM_LIGHT_CUTOUTS.map((c) => (
                    <option key={c} value={c}>{CUTOUT_LABEL[c][lang]}</option>
                  ))}
                </select>
              </label>
              <label className="tiny">
                {L.switchGroup[lang]}
                <select
                  value={selectedLight.group}
                  disabled={locked}
                  onChange={(e) => patchSelectedLight({ group: e.target.value as CustomLightGroup })}
                >
                  {CUSTOM_LIGHT_GROUPS.map((g) => (
                    <option key={g} value={g}>{LIGHT_GROUP_LABEL[g][lang]}</option>
                  ))}
                </select>
              </label>
              <label className="tiny">
                {lang === "en" ? "Power (W)" : "功率 (W)"}
                <input
                  type="number"
                  min={3}
                  max={60}
                  value={selectedLight.watts}
                  disabled={locked}
                  onChange={(e) => patchSelectedLight({ watts: Math.max(3, Math.min(60, Number(e.target.value) || 7)) })}
                />
              </label>
              <div className="tiny">
                <span>{lang === "en" ? "Nudge (±0.1m)" : "坐标微调"}</span>
                <div className="lighting-nudge-btns">
                  <button type="button" className="scope-chip" disabled={locked} onClick={() => patchSelectedLight({ x: Math.round((selectedLight.x - 0.1) * 100) / 100 })}>←X</button>
                  <button type="button" className="scope-chip" disabled={locked} onClick={() => patchSelectedLight({ x: Math.round((selectedLight.x + 0.1) * 100) / 100 })}>X→</button>
                  <button type="button" className="scope-chip" disabled={locked} onClick={() => patchSelectedLight({ z: Math.round((selectedLight.z - 0.1) * 100) / 100 })}>↑Z</button>
                  <button type="button" className="scope-chip" disabled={locked} onClick={() => patchSelectedLight({ z: Math.round((selectedLight.z + 0.1) * 100) / 100 })}>↓Z</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 《灯具开孔径 (55/75mm) 与采购清单》 */}
        <div className="lighting-cutout-bom" data-testid="lighting-cutout-bom">
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="row-between">
              <b style={{ fontSize: 13 }}>{L.cutoutTitle[lang]}</b>
              <span className="chip ok" style={{ flex: "none" }}>Ra≥97</span>
            </div>
            <div>
              <button
                type="button"
                className="btn-pill ghost small"
                disabled={cutoutBom.totalFixtures === 0}
                data-testid="lighting-export-cutout-btn"
                onClick={exportCutoutSheet}
              >
                🖨️ {L.exportCutout[lang]}
              </button>
            </div>
          </div>
          {cutoutBom.totalFixtures === 0 ? (
            <p className="muted tiny" style={{ margin: "6px 0 0" }}>
              {lang === "en"
                ? "Click “One-Click No-Main-Light” or add fixtures above to generate the carpenter cutout & procurement schedule."
                : "点击上方「一键无主灯方案」或自由添加灯具，自动汇总 Ø55/75mm 木工吊顶开孔与采购清单。"}
            </p>
          ) : (
            <>
              <div className="lighting-cutout-kpis">
                <span><b>{cutoutBom.totalFixtures}</b> {lang === "en" ? "fixtures" : "盏灯具"}</span>
                <span><b>{cutoutBom.totalCutoutHoles}</b> {lang === "en" ? "round holes" : "个圆孔(55/75mm)"}</span>
                <span><b>{cutoutBom.totalLinearMeters}m</b> {lang === "en" ? "20mm slot" : "线性预埋槽"}</span>
                <span><b>¥{cutoutBom.estimatedTotalCny.toLocaleString("en")}</b> {lang === "en" ? "est." : "预估采购"}</span>
              </div>
              <div className="lighting-cutout-table-wrap">
                <table className="lighting-cutout-table">
                  <thead>
                    <tr>
                      <th>{lang === "en" ? "Fixture & Cutout" : "灯具 / 开孔径"}</th>
                      <th>{lang === "en" ? "Optics" : "色温 / 显指"}</th>
                      <th>{lang === "en" ? "Qty" : "数量"}</th>
                      <th>{lang === "en" ? "Est." : "预估"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cutoutBom.items.map((it) => (
                      <tr key={it.key}>
                        <td className="lighting-cutout-name-cell">
                          <div>{it.label[lang]}</div>
                          <b className="lighting-cutout-pill">{it.cutoutLabel[lang]}</b>
                        </td>
                        <td>{it.kelvin}K · {it.beamAngleDeg}°<br /><small className="muted">Ra≥{it.cri}</small></td>
                        <td>{it.qty}{it.totalLinearM ? ` (${it.totalLinearM}m)` : ""}</td>
                        <td><b>¥{it.subtotalCny.toLocaleString("en")}</b></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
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
              <span><i style={{ background: "#3B82F6" }} />{L.legendDark[lang]}</span>
              <span><i style={{ background: "#059669" }} />{L.legendOk[lang]}</span>
              <span><i style={{ background: "#DC2626" }} />{L.legendBright[lang]}</span>
              <span><i style={{ background: "#D97706" }} />{L.legendSunPatch[lang]}</span>
            </span>
          </div>
          <LightingPlanSvg
            fp={fp}
            analysis={analysis}
            layer={layer}
            selectedRoomId={selectedRoomId}
            onSelectRoom={setSelectedRoomId}
            customLights={customLights}
            selectedLightId={selectedLightId}
            onSelectLight={setSelectedLightId}
            lang={lang}
          />
          <p className="muted tiny">{analysis.sunStudy.summary[lang]}</p>
        </div>
      </div>

      {/* 3. Per-room Lux & Sun Health Cards (progressive disclosure) */}
      <CollapsibleAdvanced
        title={L.roomsHeading[lang]}
        badge={`${analysis.passCount}/${analysis.rooms.length}`}
      >
        {!analysis.kelvinConsistent && (
          <div style={{ marginBottom: 8 }}>
            <span className="chip warn">{L.kelvinWarn[lang]} ({analysis.kelvinSpreadK}K)</span>
          </div>
        )}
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
      </CollapsibleAdvanced>
    </div>
  );
}
