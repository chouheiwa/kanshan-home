"use client";

// Item #168 (Kujiale Tier 1): Single-Surface Wall & Floor "Material Eyedropper + Material Brush" Panel
// Features authentic Chinese paint swatch codes, feature wall 3D textures, Chevron/Herringbone flooring,
// 1-click room-wide fill, undo stroke, and live auxiliary BOM wastage comparison (12% Chevron / 10% Herringbone vs 5%).
import { useMemo, useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import {
  BASELINE_FLOOR_WASTAGE_PCT,
  SURFACE_MATERIALS,
  computeSurfaceFinishBom,
  findSurfaceMaterial,
  formatSurfaceMaterialName,
  wallSurfaceKey,
  type SurfaceFinishesState,
  type SurfaceMaterialCategory,
  type SurfaceMaterialSpec,
} from "@/lib/home/surfaceBrush";
import type { Floorplan, Lang } from "@/lib/home/types";
import { PanelHeader, SegmentedTabs } from "./PanelPrimitives";

const COPY = {
  title: tr("Material Brush & Eyedropper", "单面材质刷 & 材质吸管", "單面材質刷 & 材質吸管", "単面マテリアルブラシ＆スポイト"),
  sub: tr(
    "Paint any single wall or room floor in 3D with one click, eyedropper existing finishes, and track Chevron/Herringbone wastage live.",
    "选色后在 3D 视口单击任意单面墙或房间地面即可上色，支持吸管取色、同房间四面墙一键通刷与鱼骨拼/人字拼实时损耗算量。",
    "選色後在 3D 視口單擊任意單面牆或房間地面即可上色，支援吸管取色、同房間四面牆一鍵通刷與魚骨拼/人字拼即時損耗算量。",
    "3D上の任意の壁面や床をワンクリックで塗装・変更。スポイト機能とヘリンボーンのロス率積算に連動します。",
  ),
  modeBrush: tr("Brush Mode", "材质刷", "材質刷", "ブラシ"),
  modeEyedrop: tr("Eyedropper", "吸管取色", "吸管取色", "スポイト"),
  modeOff: tr("Stop Tool", "退出画笔", "退出畫筆", "終了"),
  undo: tr("Undo Stroke", "撤销上一次刷涂", "撤銷上一次刷塗", "直前を戻す"),
  resetAll: tr("Reset All", "清空覆写", "清空覆寫", "リセット"),
  tabPaint: tr("Wall Paints", "乳胶漆色卡", "乳膠漆色卡", "ペイント"),
  tabFeature: tr("Accent Walls", "网红背景墙", "網紅背景牆", "アクセント壁"),
  tabFloor: tr("Floors", "鱼骨/人字地板", "魚骨/人字地板", "床・寄木"),
  quickRoom: tr("Target Room", "当前房间", "當前房間", "対象部屋"),
  paintAllWalls: tr("Paint All 4 Walls", "一键刷同房间四面墙", "一鍵刷同房間四面牆", "部屋全壁を一括塗装"),
  paintFloor: tr("Apply to Room Floor", "铺贴该房间地面", "鋪貼該房間地面", "この部屋の床に適用"),
  singleWallQuick: tr("Or pick a wall face directly:", "或点选下方单面墙：", "或點選下方單面牆：", "または壁面を直接選択："),
  activeTipBrushWall: tr(
    "Hover any wall in 3D (blue highlight) and click to paint that single face.",
    "材质刷已开启：鼠标悬停 3D 中任意一面墙（亮蓝框）单击即可刷涂该单面。",
    "材質刷已開啟：滑鼠懸停 3D 中任意一面牆（亮藍框）單擊即可刷塗該單面。",
    "ブラシ有効：3D壁面にカーソルを合わせてクリックで塗装。",
  ),
  activeTipBrushFloor: tr(
    "Hover any room floor in 3D (blue highlight) and click to apply pattern.",
    "地面刷已开启：鼠标悬停 3D 中任意房间地面（亮蓝框）单击即可铺贴。",
    "地面刷已開啟：滑鼠懸停 3D 中任意房間地面（亮藍框）單擊即可鋪貼。",
    "床ブラシ有効：3D床面をクリックしてパターンを適用。",
  ),
  activeTipEye: tr(
    "Eyedropper active: click any wall or floor in 3D to sample its material and switch back to Brush.",
    "吸管模式：单击 3D 中任意一面墙或地面，立即吸取材质并自动切回「材质刷」模式。",
    "吸管模式：單擊 3D 中任意一面牆或地面，立即吸取材質並自動切回「材質刷」模式。",
    "スポイト有効：3D上の壁や床をクリックして材質を採取します。",
  ),
  bomTitle: tr("Auxiliary Material & Wastage Takeoff", "单面辅材与拼法损耗实时算量", "單面輔材與拼法損耗即時算量", "副資材・ロス率リアルタイム積算"),
  bomEmpty: tr(
    "Click any wall or floor in 3D (or use quick apply above) to see live paint, accent panel & Chevron/Herringbone wastage.",
    "点击 3D 墙面/地面或上方快捷按钮上色后，此处实时计算乳胶漆桶数、木格栅/岩板面积及鱼骨拼/人字拼损耗差价。",
    "點擊 3D 牆面/地面或上方快捷按鈕上色後，此處即時計算乳膠漆桶數、木格柵/岩板面積及魚骨拼/人字拼損耗差價。",
    "壁や床に適用すると、塗料缶数やヘリンボーンのロス差額がここに即時表示されます。",
  ),
  demoPreviewNote: tr(
    "Demo preview mode: brush & eyedropper work live in 3D locally; clone to save permanently.",
    "示范屋本地实时预览：可直接刷涂体验 3D 材质与损耗算量，复制为我的方案后永久保存。",
    "示範屋本地即時預覽：可直接刷塗體驗 3D 材質與損耗算量，複製為我的方案後永久保存。",
    "デモプレビュー：3D上で自由に試せます（保存には複製が必要です）。",
  ),
};

type BrushCategoryTab = "wall_paint" | "wall_feature" | "floor";

type Props = {
  fp: Floorplan;
  lang: Lang;
  ceilingH?: number;
  surfaceFinishes?: SurfaceFinishesState;
  brushMode: "brush" | "eyedropper" | null;
  activeMaterialId: string;
  canUndo: boolean;
  readOnly?: boolean;
  onSelectMaterial: (materialId: string) => void;
  onChangeBrushMode: (mode: "brush" | "eyedropper" | null) => void;
  onBrushWall: (roomId: string, wallIndex: number) => void;
  onBrushAllRoomWalls: (roomId: string) => void;
  onBrushFloor: (roomId: string) => void;
  onUndo: () => void;
  onResetAll: () => void;
};

export function MaterialBrushPanel({
  fp,
  lang,
  ceilingH = 2.6,
  surfaceFinishes,
  brushMode,
  activeMaterialId,
  canUndo,
  readOnly,
  onSelectMaterial,
  onChangeBrushMode,
  onBrushWall,
  onBrushAllRoomWalls,
  onBrushFloor,
  onUndo,
  onResetAll,
}: Props) {
  const activeSpec = findSurfaceMaterial(activeMaterialId) ?? SURFACE_MATERIALS[0];
  const [catTab, setCatTab] = useState<BrushCategoryTab>(() =>
    activeSpec.target === "floor"
      ? "floor"
      : activeSpec.category === "wall_feature"
        ? "wall_feature"
        : "wall_paint",
  );
  const [selectedRoomId, setSelectedRoomId] = useState<string>(
    () => fp.rooms.find((r) => r.kind === "living")?.id ?? fp.rooms[0]?.id ?? "",
  );

  const effectiveRoom = fp.rooms.find((r) => r.id === selectedRoomId) ?? fp.rooms[0];

  const items: SurfaceMaterialSpec[] = useMemo(() => {
    if (catTab === "floor") {
      return SURFACE_MATERIALS.filter((m) => m.target === "floor");
    }
    return SURFACE_MATERIALS.filter((m) => m.category === (catTab as SurfaceMaterialCategory));
  }, [catTab]);

  const bom = useMemo(
    () => computeSurfaceFinishBom(fp, surfaceFinishes, ceilingH),
    [fp, surfaceFinishes, ceilingH],
  );

  const handlePickSwatch = (spec: SurfaceMaterialSpec) => {
    onSelectMaterial(spec.id);
    if (brushMode !== "brush") onChangeBrushMode("brush");
  };

  return (
    <div className="wb-drawer-section kj-brush-panel" data-testid="material-brush-panel">
      <div className="soft-card">
        <PanelHeader title={COPY.title[lang]} lang={lang} />
        <p className="muted small" style={{ marginTop: 2, marginBottom: 10 }}>
          {COPY.sub[lang]}
        </p>

        {/* Mode Bar: Brush / Eyedropper / Undo / Exit */}
        <div className="kj-brush-modebar" role="toolbar" aria-label={COPY.title[lang]}>
          <button
            type="button"
            className={`btn-pill small ${brushMode === "brush" ? "primary" : "ghost"}`}
            data-testid="brush-mode-btn"
            aria-pressed={brushMode === "brush"}
            onClick={() => onChangeBrushMode(brushMode === "brush" ? null : "brush")}
          >
            🖌️ {COPY.modeBrush[lang]}
          </button>
          <button
            type="button"
            className={`btn-pill small ${brushMode === "eyedropper" ? "primary" : "ghost"}`}
            data-testid="eyedropper-mode-btn"
            aria-pressed={brushMode === "eyedropper"}
            onClick={() => onChangeBrushMode(brushMode === "eyedropper" ? null : "eyedropper")}
          >
            🧪 {COPY.modeEyedrop[lang]}
          </button>
          <button
            type="button"
            className="btn-pill ghost small"
            data-testid="brush-undo-btn"
            disabled={!canUndo}
            onClick={onUndo}
          >
            ↩ {COPY.undo[lang]}
          </button>
          {brushMode && (
            <button
              type="button"
              className="btn-pill ghost small"
              data-testid="brush-exit-btn"
              onClick={() => onChangeBrushMode(null)}
            >
              ✕ {COPY.modeOff[lang]}
            </button>
          )}
        </div>

        {/* Active Material Chip + Live Interactive Hint */}
        <div className="kj-brush-active-banner" data-testid="brush-active-spec">
          <span
            className="kj-swatch-dot"
            style={{
              background: activeSpec.secondaryHex
                ? `linear-gradient(135deg, ${activeSpec.swatchHex} 50%, ${activeSpec.secondaryHex} 50%)`
                : activeSpec.swatchHex,
            }}
          />
          <div className="kj-brush-active-meta">
            <strong>{formatSurfaceMaterialName(activeSpec, lang)}</strong>
            <span>
              {activeSpec.tag[lang]} · ¥{activeSpec.unitPriceCnyM2}/㎡
            </span>
          </div>
        </div>

        {brushMode && (
          <div className="kj-brush-tip" role="status">
            {brushMode === "eyedropper"
              ? COPY.activeTipEye[lang]
              : activeSpec.target === "floor"
                ? COPY.activeTipBrushFloor[lang]
                : COPY.activeTipBrushWall[lang]}
          </div>
        )}

        {readOnly && <p className="kj-brush-demo-note">{COPY.demoPreviewNote[lang]}</p>}

        {/* Category Tabs */}
        <div style={{ marginTop: 10 }}>
          <SegmentedTabs
            value={catTab}
            onChange={(next) => {
              setCatTab(next);
              const first = SURFACE_MATERIALS.find((m) =>
                next === "floor" ? m.target === "floor" : m.category === next,
              );
              if (first && ((next === "floor") !== (activeSpec.target === "floor"))) {
                onSelectMaterial(first.id);
              }
            }}
            ariaLabel={COPY.title[lang]}
            compact
            items={[
              { id: "wall_paint", label: COPY.tabPaint[lang], testId: "brush-tab-paint" },
              { id: "wall_feature", label: COPY.tabFeature[lang], testId: "brush-tab-feature" },
              { id: "floor", label: COPY.tabFloor[lang], testId: "brush-tab-floor" },
            ]}
          />
        </div>

        {/* Swatch Grid */}
        <div className="kj-swatch-grid" role="listbox" aria-label={COPY.title[lang]}>
          {items.map((spec) => {
            const active = spec.id === activeSpec.id;
            const patternClass = `kj-pat-${spec.pattern}`;
            return (
              <button
                key={spec.id}
                type="button"
                role="option"
                aria-selected={active}
                data-testid={`swatch-${spec.id}`}
                className={`kj-swatch-card${active ? " is-active" : ""}`}
                onClick={() => handlePickSwatch(spec)}
              >
                <span
                  className={`kj-swatch-preview ${patternClass}`}
                  style={{
                    backgroundColor: spec.swatchHex,
                    ["--swatch-sec" as string]: spec.secondaryHex ?? "#ffffff33",
                  }}
                >
                  <em className="kj-swatch-badge">{spec.tag[lang]}</em>
                </span>
                <span className="kj-swatch-name">{spec.name[lang]}</span>
                {spec.brandCode && <span className="kj-swatch-code">{spec.brandCode}</span>}
              </button>
            );
          })}
        </div>

        {/* Room-Level Quick Apply (Paint all 4 walls / pick specific wall face / apply floor) */}
        {effectiveRoom && (
          <div className="kj-room-quick-box">
            <div className="kj-room-quick-head">
              <label className="small muted" htmlFor="kj-brush-room-select">
                {COPY.quickRoom[lang]}
              </label>
              <select
                id="kj-brush-room-select"
                data-testid="brush-room-select"
                value={effectiveRoom.id}
                onChange={(e) => setSelectedRoomId(e.target.value)}
              >
                {fp.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name[lang]} ({r.area}㎡)
                  </option>
                ))}
              </select>
            </div>

            {activeSpec.target === "wall" ? (
              <>
                <button
                  type="button"
                  className="btn-pill primary small"
                  style={{ width: "100%", justifyContent: "center" }}
                  data-testid="brush-room-all-walls-btn"
                  onClick={() => onBrushAllRoomWalls(effectiveRoom.id)}
                >
                  🎨 {COPY.paintAllWalls[lang]}（{effectiveRoom.name[lang]}）
                </button>
                <div className="kj-wall-face-pills">
                  <span className="muted tiny">{COPY.singleWallQuick[lang]}</span>
                  <div className="kj-wall-pill-row">
                    {effectiveRoom.polygon.map((pt, idx) => {
                      const next = effectiveRoom.polygon[(idx + 1) % effectiveRoom.polygon.length];
                      const lenMm = Math.round(Math.hypot(next.x - pt.x, next.z - pt.z) * 1000);
                      const appliedId = surfaceFinishes?.walls?.[wallSurfaceKey(effectiveRoom.id, idx)];
                      const appliedSpec = findSurfaceMaterial(appliedId);
                      return (
                        <button
                          key={idx}
                          type="button"
                          className={`kj-wall-face-btn${appliedSpec ? " has-finish" : ""}`}
                          data-testid={`brush-wall-face-${effectiveRoom.id}-${idx}`}
                          onClick={() => onBrushWall(effectiveRoom.id, idx)}
                        >
                          {appliedSpec && (
                            <i className="kj-mini-dot" style={{ background: appliedSpec.swatchHex }} />
                          )}
                          <span>
                            {lang === "en" ? `W${idx + 1}` : `墙${idx + 1}`} · {lenMm}mm
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="btn-pill primary small"
                style={{ width: "100%", justifyContent: "center" }}
                data-testid="brush-room-floor-btn"
                onClick={() => onBrushFloor(effectiveRoom.id)}
              >
                🪵 {COPY.paintFloor[lang]}（{effectiveRoom.name[lang]} · {effectiveRoom.area}㎡）
              </button>
            )}
          </div>
        )}
      </div>

      {/* Auxiliary Material & Wastage Comparison BOM Card */}
      <div className="soft-card" data-testid="surface-brush-bom">
        <div className="kj-bom-head">
          <h4>{COPY.bomTitle[lang]}</h4>
          {(bom.overriddenWallCount > 0 || bom.overriddenFloorCount > 0) && (
            <button
              type="button"
              className="btn-pill ghost small"
              data-testid="brush-reset-all-btn"
              onClick={onResetAll}
            >
              {COPY.resetAll[lang]}
            </button>
          )}
        </div>

        {bom.lines.length === 0 ? (
          <p className="muted small">{COPY.bomEmpty[lang]}</p>
        ) : (
          <>
            <div className="kj-bom-kpis">
              <div className="kj-bom-kpi">
                <span>{lang === "en" ? "Painted Surfaces" : "已刷单面"}</span>
                <strong>
                  {bom.overriddenWallCount}
                  {lang === "en" ? " walls" : "墙"} / {bom.overriddenFloorCount}
                  {lang === "en" ? " floors" : "地"}
                </strong>
              </div>
              <div className="kj-bom-kpi">
                <span>{lang === "en" ? "Est. Material + Labor" : "单面换材总估"}</span>
                <strong>¥{bom.totalCostCny.toLocaleString()}</strong>
              </div>
            </div>

            {bom.totalExtraFloorWastageCostCny > 0 && (
              <div className="kj-wastage-callout" data-testid="brush-wastage-delta">
                <strong>
                  {lang === "en"
                    ? `Pattern Wastage Premium: +¥${bom.totalExtraFloorWastageCostCny.toLocaleString()}`
                    : `拼法损耗对比：比常规通铺(${Math.round(BASELINE_FLOOR_WASTAGE_PCT * 100)}%)多花约 +¥${bom.totalExtraFloorWastageCostCny.toLocaleString()}`}
                </strong>
                <span>
                  {lang === "en"
                    ? "Chevron (12%) & Herringbone (10%) require diagonal 45°/90° border cuts."
                    : "法式鱼骨拼（12%损耗）/ 经典人字拼（10%损耗）边角斜切余料较多，预算已自动计入。"}
                </span>
              </div>
            )}

            <ul className="kj-bom-list">
              {bom.lines.map((line) => (
                <li key={line.materialId} className="kj-bom-row">
                  <span className="kj-mini-dot" style={{ background: line.spec.swatchHex }} />
                  <div className="kj-bom-row-main">
                    <strong>{line.spec.name[lang]}</strong>
                    <span>
                      {lang === "en" ? "Net" : "净面"} {line.netAreaM2}㎡ · {lang === "en" ? "Waste" : "损耗"}{" "}
                      {Math.round(line.wastagePct * 100)}% → {line.grossAreaM2}㎡
                      {line.paintBuckets5L ? ` · ≈${line.paintBuckets5L}${lang === "en" ? "×5L" : "桶(5L)"}` : ""}
                    </span>
                  </div>
                  <div className="kj-bom-row-cost">
                    <strong>¥{line.estimatedCostCny.toLocaleString()}</strong>
                    {line.extraWastageCostCny > 0 && (
                      <em>+{line.extraWastageAreaM2}㎡ (+¥{line.extraWastageCostCny})</em>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
