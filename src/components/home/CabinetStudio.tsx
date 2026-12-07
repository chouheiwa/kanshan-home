"use client";

// Stage 3: C-end Parametric Custom Cabinet Studio (Wardrobe / Kitchen / Entryway / TV Wall).
// Intuitive building-block configurator with live SVG front elevation, transparent projection-vs-expanded-vs-factory
// anti-pitfall cost breakdown, 2D cut-sheet utilization preview, and one-click DXF / CSV / glTF factory exports.
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { tr } from "@/lib/home/electric/labels";
import {
  BOARD_FORMATS,
  BOARD_MATERIAL_LABEL,
  BOARD_MATERIALS,
  CABINET_KIND_LABEL,
  CABINET_KINDS,
  CABINET_PRESETS,
  DOOR_CRAFT_META,
  DOOR_STYLE_LABEL,
  DOOR_STYLES,
  FEATURED_DOOR_CRAFTS,
  GRAIN_DIR_LABEL,
  GRAIN_DIRECTIONS,
  GRID_CELL_CONTENT_LABEL,
  HANDLE_CRAFTS,
  HANDLE_CRAFT_META,
  HARDWARE_TIER_LABEL,
  HARDWARE_TIERS,
  ZONE_KIND_LABEL,
  ZONE_KINDS,
  buildCabinetBom,
  createCabinetFromPreset,
  decomposeCabinet,
  exportCabinetBomToCsv,
  exportCabinetsToGltf,
  exportCutlistToDxf,
  initCabinetGrid,
  isFlutedGlassDoor,
  isHandlelessDoor,
  layoutCabinetGrid,
  listGridLeafCells,
  mergeGridCell,
  placeCabinetOnBestWall,
  reorderCabinetZones,
  resolveDoorCraftVisual,
  resolveHandleCraft,
  setGridCellContent,
  splitGridCellHorizontal,
  splitGridCellVertical,
  suggestCabinetsForFloorplan,
  summarizeCabinetCraftBom,
  TALL_DOOR_STRAIGHTENER_THRESHOLD_MM,
  toggleGridCellLed,
  type BoardMaterial,
  type CabinetGridNode,
  type CabinetKind,
  type CabinetMepPoint,
  type CabinetSettings,
  type CabinetSpec,
  type CutSheet,
  type DoorStyle,
  type GrainDirection,
  type HandleCraft,
  type HardwareTier,
  type ZoneConfig,
  type ZoneKind,
} from "@/lib/home/cabinet";
import type { Design, Floorplan, Lang, Units } from "@/lib/home/types";
import { fmtArea, fmtDims, fmtLen, fmtVolume, unitsOf } from "@/lib/home/units";
import { auditKitchenBathLanding, type KitchenBathCheckItem } from "@/lib/home/kitchenBathAudit";
import { auditWholeHomeStorage, defaultStorageNeedProfile, type StorageNeedProfile } from "@/lib/home/storageAudit";
import { CollapsibleAdvanced, PanelHeader, SegmentedTabs, type PanelStatus } from "./PanelPrimitives";
import { money } from "./ui";

const C = {
  studioTitle: tr("Custom Cabinet Studio", "全屋定制柜工坊", "全屋訂造櫃工坊", "カスタム収納スタジオ"),
  studioSub: tr(
    "Design wardrobes & kitchen runs with live 3D preview, transparent pricing & factory cutlists.",
    "选房间配置衣柜、橱柜与玄关柜，实时联动 3D、对比投影/展开报价与工厂排料图。",
    "揀房間配置衣櫃、廚櫃與玄關櫃，即時聯動 3D、對比投影/展開報價與工廠排料圖。",
    "部屋ごとに造作収納を設計し、3D・透明見積・工場カットリストを連動します。",
  ),
  advTitle: tr("Board grain & back-panel specs", "进阶板材工艺参数（纹路/背板）", "進階板材工藝參數（紋路/背板）", "木目方向・背板仕様（詳細）"),
  tabDesign: tr("Design", "柜体立面", "櫃體立面", "設計・立面"),
  tabStorageKb: tr("Storage & Bath", "收纳与厨卫", "收納與廚衛", "収納・水回り"),
  tabCost: tr("Pricing", "透明核价", "透明核價", "見積・防坑"),
  tabCutlist: tr("Cutlist", "板材排料", "板材排料", "板取り出力"),
  bathOptionsTitle: tr("Bathroom 3D Fixtures & Wall-Hung Toilet", "卫浴悬浮柜细节 & 壁挂马桶 3D 预览", "衛浴懸浮櫃細節 & 壁掛馬桶 3D 預覽", "洗面・壁掛けトイレ3Dオプション"),
  optWallHungToilet: tr("Wall-hung toilet (concealed cistern false wall + flush plate)", "壁挂马桶（隐藏式水箱假墙 + 检修面板）", "壁掛馬桶（隱藏水箱假牆 + 檢修面板）", "壁掛けトイレ（ライニング壁＋点検パネル）"),
  optWetDryCurb: tr("Wet/dry separation shower curb + glass screen", "干湿分离挡水条 + 淋浴玻璃隔断", "乾濕分離擋水條 + 淋浴隔斷", "乾湿分離止水縁＋シャワーガラス"),
  optUnderLed: tr("Under-vanity anti-splash sensor LED strip", "下沿防溅感应灯带", "下沿防濺感應燈帶", "下端センサー防滴LED"),
  optWallDrain: tr("Wall-drain U-cutout clearance", "墙排下水避让槽示意", "牆排下水避讓槽示意", "壁排水回避クリアランス"),
  optHighLowStep: tr("Enable 9cm golden high-low countertop step in 3D", "3D 启用 9cm 黄金高低台面落差", "3D 啟用 9cm 高低台面落差", "3D高低差9cmカウンター有効"),
  storageTitle: tr("Whole-Home Storage Volume & Ratio Audit", "全屋收纳容积 & 储物率实时评估", "全屋收納容積 & 儲物率實時評估", "全館収納容積＆収納率診断"),
  kbTitle: tr("Kitchen High-Low Ergonomics & Wet-Area Audit", "厨房黄金高低台面 & 厨卫阳台防坑专检", "廚房高低台面 & 廚衛陽台防坑專檢", "キッチン高低差・水回り防坑診断"),
  chefHeight: tr("Primary cook height (cm)", "常做饭人身高 (cm)", "常煮飯身高 (cm)", "主に料理する方の身長 (cm)"),
  applyHighLow: tr("Sync height to kitchen base", "一键同步高低台到厨房地柜", "一鍵同步高低台到廚房地櫃", "キッチン下台へ反映"),
  fly3d: tr("3D Fly-to", "3D 飞镜", "3D 飛鏡", "3D確認"),
  quickLiving: tr("Quick-add Wave 3 living cabinets:", "高频厨卫阳台定制柜一键落位：", "高頻廚衛陽台櫃一鍵落位：", "水回り・造作収納クイック追加："),
  autoSuggest: tr("Auto-design for home", "按户型一键配柜", "按戶型一鍵配櫃", "間取りから自動提案"),
  addPreset: tr("+ Add template…", "+ 添加柜体模板…", "+ 新增櫃體模板…", "+ テンプレートを追加…"),
  save: tr("Save cabinets", "保存定制柜方案", "儲存訂造櫃方案", "収納プランを保存"),
  saving: tr("Saving…", "保存中…", "儲存緊…", "保存中…"),
  saved: tr("Saved", "已保存", "已儲存", "保存済み"),
  unsaved: tr("Unsaved changes", "有未保存更改", "有未儲存更改", "未保存の変更あり"),
  failed: tr("Could not save", "保存失败", "儲存失敗", "保存できませんでした"),
  emptyHint: tr(
    "No custom cabinets yet. Click “Auto-design for home” or add a wardrobe / kitchen template above.",
    "还没有配置定制柜。点击上方「按户型一键配柜」或选择一个衣柜/橱柜模板开始。",
    "仲未配置訂造櫃。撳上方「按戶型一鍵配櫃」或揀一個衣櫃/櫥櫃模板開始。",
    "カスタム収納がまだありません。「間取りから自動提案」またはテンプレートから追加してください。",
  ),
  duplicate: tr("Duplicate", "复制", "複製", "複製"),
  remove: tr("Delete", "删除", "刪除", "削除"),
  peekInside: tr("Show interior", "透视内部格局", "透視內部格局", "内部を表示"),
  showDoors: tr("Closed doors", "关闭门板外观", "關閉門板外觀", "扉を閉じて表示"),
  // Stage 11: Interactive 3D Door/Drawer Animation & Non-Standard Cabinet Controls
  animOpenDoors: tr("Demo Open Doors/Drawers", "演示开关门/抽屉", "演示開關門/抽屜", "扉・引出し開閉デモ"),
  animCloseDoors: tr("Close Doors/Drawers", "还原关闭门/抽屉", "還原關閉門/抽屜", "扉・引出しを閉じる"),
  cornerWing: tr("L-Corner Return Wing", "L型转角延伸柜", "L型轉角延伸櫃", "L字コーナー袖"),
  cornerSideLeft: tr("Left return", "左侧转角", "左側轉角", "左L字"),
  cornerSideRight: tr("Right return", "右侧转角", "右側轉角", "右L字"),
  beamNotch: tr("Ceiling-Beam Notch Cutout", "顶梁避让切角（到顶衣柜）", "頂樑避讓切角（到頂衣櫃）", "天井梁欠き込み加工"),
  beamNotchW: tr("Notch W", "切角宽", "切角闊", "欠き幅"),
  beamNotchH: tr("Notch H", "切角高", "切角高", "欠き高"),
  interiorLed: tr("Interior Motion-Sensor LED Strips", "柜内感应 LED 灯带", "櫃內感應 LED 燈帶", "庫内センサーLED照明"),
  straightenerAuto: tr("Auto straightener bars (>2.2m)", "已自动配门板拉直器 (>2.2m)", "已自動配門板拉直器 (>2.2m)", "反り止め金具自動追加 (>2.2m)"),
  moveUp: tr("Move up", "上移", "上移", "上へ"),
  moveDown: tr("Move down", "下移", "下移", "下へ"),
  nonStdTitle: tr("Non-standard corner, beam notch & LED", "非标转角 / 避梁切角 / 柜内灯带", "非標轉角 / 避樑切角 / 櫃內燈帶", "L字コーナー・梁欠き・庫内LED"),
  room: tr("Room", "所属房间", "所屬房間", "配置する部屋"),
  unassigned: tr("Unassigned", "未绑定房间", "未綁定房間", "未指定"),
  kind: tr("Cabinet type", "柜体品类", "櫃體品類", "キャビネット種別"),
  width: tr("Width", "柜宽", "櫃闊", "幅"),
  height: tr("Height", "柜高", "櫃高", "高さ"),
  depth: tr("Depth", "柜深", "櫃深", "奥行"),
  material: tr("Board material", "板材材质", "板材材質", "板材素材"),
  doorStyle: tr("Door style", "门板工艺", "門板工藝", "扉デザイン"),
  hardware: tr("Hardware tier", "五金档位", "五金檔位", "金物グレード"),
  grain: tr("Wood grain", "木纹方向", "木紋方向", "木目方向"),
  backThick: tr("Back panel", "背板厚度", "背板厚度", "背板厚"),
  back9: tr("9mm dado (recommended)", "9mm 插槽背板（推荐）", "9mm 插槽背板（推薦）", "9mm 溝入れ（推奨）"),
  back5: tr("5mm thin back (budget)", "5mm 薄背板（不推荐）", "5mm 薄背板（不推薦）", "5mm 薄板（非推奨）"),
  carcassColor: tr("Carcass colour", "柜体色", "櫃體色", "本体色"),
  doorColor: tr("Door colour", "门板色", "門板色", "扉色"),
  zonesTitle: tr("Internal building blocks (bays)", "内部格局分区（积木式组合）", "內部格局分區（積木式組合）", "内部レイアウト区画"),
  addZone: tr("+ Add bay", "+ 增加分区", "+ 增加分區", "+ 区画を追加"),
  shelves: tr("Shelves", "层板", "層板", "棚板"),
  drawers: tr("Drawers", "抽屉", "抽屜", "引出し"),
  ratio: tr("Width share", "宽度比例", "闊度比例", "幅比率"),
  projCard: tr("Showroom projection quote", "展厅按「投影面积」报价参考", "展廳按「投影面積」報價參考", "店舗の投影面積見積目安"),
  expCard: tr("Showroom expanded quote", "展厅按「展开面积」报价参考", "展廳按「展開面積」報價參考", "店舗の展開面積見積目安"),
  factoryCard: tr("GBA / Foshan factory direct", "佛山定制厂拆单直供估算", "佛山訂造廠拆單直供估算", "工場ダイレクト明細見積"),
  ratioBadge: tr("Expanded / Projection", "展开 / 投影比", "展開 / 投影比", "展開 / 投影比"),
  pitfallTitle: tr("Homeowner anti-pitfall checks", "业主避坑核对清单", "業主避坑核對清單", "見積もりチェックポイント"),
  freightTitle: tr("Flat-pack shipping & landed estimate", "平板拆装出口与到岸参考", "平板拆裝出口與到岸參考", "フラットパック輸送・到着目安"),
  estLanded: tr("Est. landed total", "预估含运税安装到岸", "預估連運稅安裝到岸", "輸送・関税・組立込目安"),
  localRetail: tr("Local custom retail", "当地同类定制参考", "當地同類訂造參考", "現地オーダー参考価格"),
  volumeWeight: tr("Flat-pack volume / weight", "平板包装体积 / 毛重", "平板包裝體積 / 毛重", "梱包体積 / 重量"),
  hwTitle: tr("Itemized hardware BOM", "五金配件明细清单", "五金配件明細清單", "金物明細（BOM）"),
  colItem: tr("Hardware", "五金名称", "五金名稱", "金物名"),
  colQty: tr("Qty", "数量", "數量", "数量"),
  colUnit: tr("Unit (CNY)", "单价", "單價", "単価"),
  colSub: tr("Subtotal", "小计", "小計", "小計"),
  howCalc: tr("Transparent cost breakdown", "算价明细说明", "算價明細說明", "積算の内訳"),
  boardFormat: tr("Sheet format", "原板规格", "原板規格", "定尺板サイズ"),
  kpiSheets: tr("Total sheets", "原板总张数", "原板總張數", "必要板枚数"),
  kpiUtil: tr("Board utilization", "排料利用率", "排料利用率", "歩留まり"),
  kpiOffcuts: tr("Reusable offcuts", "可用余料", "可用餘料", "再利用端材"),
  kpiEdge: tr("PUR edge banding", "PUR 封边总长", "PUR 封邊總長", "エッジ材延長"),
  downloadDxf: tr("Download DXF cutlist", "下载工厂 DXF 排料图", "下載工廠 DXF 排料圖", "DXF板取り図を出力"),
  downloadCsv: tr("Download CSV BOM", "下载 CSV 板件/五金表", "下載 CSV 板件/五金表", "CSV部品表を出力"),
  downloadGltf: tr("Download 3D glTF", "下载 3D glTF 模型", "下載 3D glTF 模型", "3D glTFを出力"),
  legendPart: tr("Nested panel", "排料板件", "排料板件", "配置部材"),
  legendOffcut: tr("Reusable offcut", "可回收余料", "可回收餘料", "再利用端材"),
  legendGrain: tr("[G] Grain locked · [R] Rotated", "[G] 顺纹锁定 · [R] 已旋转", "[G] 順紋鎖定 · [R] 已旋轉", "[G] 木目固定・[R] 回転済"),
  sheetGroup: {
    carcass: tr("Carcass", "柜体板", "櫃體板", "本体板"),
    door: tr("Door", "门板", "門板", "扉板"),
    back: tr("Back", "背板", "背板", "背板"),
  },
};

const CARCASS_SWATCHES = ["#e8dfd2", "#ebe8e2", "#dfc9ac", "#c9a87c", "#9c7a56", "#d8d4cc"];
const DOOR_SWATCHES = ["#f3efe8", "#ede7dc", "#d9dfd8", "#cad4dc", "#7b7873", "#c8a986", "#4a4642"];

type SubTab = "design" | "storage_kb" | "cost" | "cutlist";

type Props = {
  fp: Floorplan;
  design: Design;
  lang: Lang;
  locked: boolean;
  onSave: (cabinets: CabinetSettings) => Promise<boolean>;
  onPreview?: (cabinets: CabinetSettings) => void;
  // Stage 11: interactive 3D door/drawer open animation state synced to Studio/Scene3D
  doorsOpen?: boolean;
  onToggleDoorsOpen?: (open: boolean) => void;
  // Cross-track MEP wire-up: wall-mounted electrical/plumbing points for back-panel cutout notes in CSV BOM
  mepPoints?: CabinetMepPoint[];
  /** 点击定制柜时联动 3D 平滑飞镜高亮 */
  onFocusCabinet?: (cab: CabinetSpec) => void;
  /** Item #161: 点击厨卫/阳台防坑专检项时联动 3D 平滑飞镜 */
  onFocusPoint3D?: (pt: { x: number; y: number; z: number; distance: number; radius: number; label: string; color: string }) => void;
};

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Crisp SVG Front Elevation preview of a single custom cabinet (supports interactive free-grid cell clicking + door craft overlays). */
function CabinetElevationSvg({
  spec,
  units,
  lang,
  peekInside,
  doorsOpen = false,
  activeGrid,
  selectedCellId,
  onSelectCell,
}: {
  spec: CabinetSpec;
  units: Units;
  lang: Lang;
  peekInside: boolean;
  doorsOpen?: boolean;
  activeGrid?: CabinetGridNode;
  selectedCellId?: string | null;
  onSelectCell?: (cellId: string) => void;
}) {
  const W = spec.widthMm;
  const H = spec.heightMm;
  const padX = Math.max(240, W * 0.14);
  const padY = Math.max(220, H * 0.12);
  const vbW = W + padX * 2;
  const vbH = H + padY * 2;
  const ox = padX;
  const oy = padY;
  const T = spec.carcassThicknessMm;
  const kick = spec.kind === "kitchen_wall" || spec.kind === "bath_vanity" ? 0 : spec.toeKickMm;
  const innerW = Math.max(200, W - 2 * T);
  const innerH = Math.max(200, H - kick - 2 * T);
  const zones = spec.zones.length ? spec.zones : [{ id: "z1", kind: "shelves" as const, widthRatio: 1, shelves: 3 }];
  const divCount = Math.max(0, zones.length - 1);
  const totalRatio = zones.reduce((s, z) => s + Math.max(0.2, z.widthRatio), 0);
  const usableW = Math.max(150 * zones.length, innerW - divCount * T);

  const bayLayouts: { zone: ZoneConfig; x: number; w: number; idx: number }[] = [];
  let cx = ox + T;
  zones.forEach((zone, idx) => {
    const bw = (usableW * Math.max(0.2, zone.widthRatio)) / totalRatio;
    bayLayouts.push({ zone, x: cx, w: bw, idx });
    cx += bw + T;
  });

  const gridLayout = activeGrid ? layoutCabinetGrid(activeGrid, innerW, innerH, T) : null;
  const handleCraft = resolveHandleCraft(spec);
  const doorCraftVis = resolveDoorCraftVisual(spec.doorStyle);
  const showClosedDoors = !peekInside && !doorsOpen && spec.doorStyle !== "open";
  const fontSize = Math.max(46, Math.min(72, Math.max(W, H) * 0.028));

  return (
    <svg
      className="cab-elev-svg"
      viewBox={`0 0 ${vbW} ${vbH}`}
      role="img"
      aria-label={`${CABINET_KIND_LABEL[spec.kind][lang]} ${fmtDims([W / 1000, spec.depthMm / 1000, H / 1000], units)}`}
    >
      {/* Subtle floor line */}
      <line
        x1={ox - padX * 0.45}
        y1={oy + H}
        x2={ox + W + padX * 0.45}
        y2={oy + H}
        stroke="#b7aea0"
        strokeWidth={6}
        strokeDasharray="18 12"
      />

      {/* Outer carcass shell */}
      <rect x={ox} y={oy} width={W} height={H} fill={spec.carcassColor} stroke="#5a5248" strokeWidth={8} rx={4} />

      {/* Toe-kick recess */}
      {kick > 0 && (
        <rect
          x={ox + T}
          y={oy + H - kick}
          width={innerW}
          height={kick}
          fill="#787066"
          fillOpacity={0.32}
          stroke="#5a5248"
          strokeWidth={4}
        />
      )}

      {/* Interior shadow cavity */}
      <rect
        x={ox + T}
        y={oy + T}
        width={innerW}
        height={innerH}
        fill="#2e2923"
        fillOpacity={0.07}
      />

      {/* Item #169: Interactive Free-Grid Internal Cells (clickable 2D elevation directly synced to 3D & BOM) */}
      {gridLayout ? (
        <g>
          {/* Vertical sub-dividers */}
          {gridLayout.dividers.map((d, di) => (
            <rect
              key={`gdiv-${di}`}
              x={ox + T + d.xMm - d.wMm / 2}
              y={oy + T + (innerH - (d.yMm + d.hMm / 2))}
              width={d.wMm}
              height={d.hMm}
              fill={spec.carcassColor}
              stroke="#5a5248"
              strokeWidth={4}
            />
          ))}
          {/* Horizontal shelves */}
          {gridLayout.shelves.map((s, si) => (
            <rect
              key={`gsh-${si}`}
              x={ox + T + s.xMm - s.wMm / 2}
              y={oy + T + (innerH - (s.yMm + s.hMm / 2))}
              width={s.wMm}
              height={s.hMm}
              fill={spec.carcassColor}
              stroke="#5a5248"
              strokeWidth={3}
            />
          ))}
          {/* Interactive clickable leaf cells */}
          {gridLayout.cells.map((cell) => {
            const cellX = ox + T + cell.xMm;
            const cellY = oy + T + (innerH - (cell.yMm + cell.hMm));
            const isSel = cell.id === selectedCellId;
            return (
              <g
                key={cell.id}
                data-testid={`grid-cell-${cell.id}`}
                style={{ cursor: "pointer" }}
                onClick={() => onSelectCell?.(cell.id)}
              >
                <rect
                  x={cellX + 3}
                  y={cellY + 3}
                  width={Math.max(20, cell.wMm - 6)}
                  height={Math.max(20, cell.hMm - 6)}
                  fill={isSel ? "#DBEAFE" : "#ffffff"}
                  fillOpacity={isSel ? 0.42 : 0.12}
                  stroke={isSel ? "#2563EB" : "#94a3b8"}
                  strokeWidth={isSel ? 12 : 3}
                  strokeDasharray={isSel ? undefined : "10 8"}
                  rx={4}
                />
                {/* Cell LED strip glow along top edge */}
                {cell.ledStrip && (
                  <rect
                    x={cellX + 14}
                    y={cellY + 8}
                    width={Math.max(20, cell.wMm - 28)}
                    height={14}
                    fill="#FDE047"
                    stroke="#CA8A04"
                    strokeWidth={3}
                    rx={4}
                  />
                )}
                {/* Drawers stack */}
                {cell.content === "drawers" &&
                  Array.from({ length: cell.drawerCount ?? 3 }).map((_, di) => {
                    const cnt = cell.drawerCount ?? 3;
                    const dh = (cell.hMm - 16) / cnt;
                    const dy = cellY + 8 + di * dh;
                    return (
                      <g key={`cdr-${di}`}>
                        <rect
                          x={cellX + 10}
                          y={dy + 4}
                          width={Math.max(16, cell.wMm - 20)}
                          height={Math.max(16, dh - 8)}
                          fill={spec.doorColor}
                          stroke="#6d6458"
                          strokeWidth={4}
                          rx={3}
                        />
                        <line
                          x1={cellX + cell.wMm * 0.36}
                          y1={dy + dh * 0.5}
                          x2={cellX + cell.wMm * 0.64}
                          y2={dy + dh * 0.5}
                          stroke="#5a5248"
                          strokeWidth={7}
                          strokeLinecap="round"
                        />
                      </g>
                    );
                  })}
                {/* Hanging rod */}
                {(cell.content === "hanging_long" || cell.content === "hanging_short") && (
                  <line
                    x1={cellX + 18}
                    y1={cellY + Math.min(110, cell.hMm * 0.18)}
                    x2={cellX + cell.wMm - 18}
                    y2={cellY + Math.min(110, cell.hMm * 0.18)}
                    stroke="#64748b"
                    strokeWidth={14}
                    strokeLinecap="round"
                  />
                )}
                {/* Multi-rail pull-out trouser rack */}
                {cell.content === "trouser_rack" && (
                  <g>
                    <rect
                      x={cellX + 14}
                      y={cellY + cell.hMm * 0.42}
                      width={Math.max(20, cell.wMm - 28)}
                      height={14}
                      fill="#927d5f"
                      rx={4}
                    />
                    {[0.2, 0.35, 0.5, 0.65, 0.8].map((t, bi) => (
                      <line
                        key={bi}
                        x1={cellX + cell.wMm * t}
                        y1={cellY + cell.hMm * 0.42}
                        x2={cellX + cell.wMm * t}
                        y2={cellY + cell.hMm * 0.72}
                        stroke="#78716c"
                        strokeWidth={7}
                        strokeLinecap="round"
                      />
                    ))}
                  </g>
                )}
                {/* Cell label */}
                {cell.wMm >= 220 && cell.hMm >= 160 && cell.content !== "drawers" && (
                  <text
                    x={cellX + cell.wMm / 2}
                    y={cellY + cell.hMm / 2 + fontSize * 0.25}
                    textAnchor="middle"
                    fontSize={Math.max(34, fontSize * 0.62)}
                    fontWeight={600}
                    fill={isSel ? "#1D4ED8" : "#475569"}
                    pointerEvents="none"
                  >
                    {GRID_CELL_CONTENT_LABEL[cell.content][lang]}
                  </text>
                )}
              </g>
            );
          })}
          {/* Closed Door Craft Overlay over customGrid */}
          {showClosedDoors && spec.doorStyle !== "sliding" && (() => {
            const leafCount = Math.max(1, Math.min(8, Math.round(W / 460)));
            const leafW = (W - (leafCount + 1) * 6) / leafCount;
            const isGlass = doorCraftVis === "fluted_glass";
            return Array.from({ length: leafCount }).map((_, li) => {
              const lx = ox + 6 + li * (leafW + 6);
              const isLeftHinge = leafCount === 2 ? li === 0 : li % 2 === 0;
              const hx = isLeftHinge ? lx + leafW - 36 : lx + 36;
              const hy = oy + T + innerH * 0.48;
              return (
                <g key={`cdl-${li}`} pointerEvents="none">
                  <rect
                    x={lx}
                    y={oy + T + 4}
                    width={leafW}
                    height={innerH - 8}
                    fill={isGlass ? "#93a5b1" : spec.doorColor}
                    fillOpacity={isGlass ? 0.34 : 0.9}
                    stroke={isGlass ? "#2a2d34" : "#6b6257"}
                    strokeWidth={isGlass ? 14 : 5}
                    rx={3}
                  />
                  {doorCraftVis === "fluted_glass" &&
                    Array.from({ length: 7 }).map((_, fi) => (
                      <line
                        key={`cfl-${fi}`}
                        x1={lx + ((fi + 1) * leafW) / 8}
                        y1={oy + T + 16}
                        x2={lx + ((fi + 1) * leafW) / 8}
                        y2={oy + T + innerH - 16}
                        stroke="#e2e8f0"
                        strokeWidth={4}
                        opacity={0.78}
                      />
                    ))}
                  {doorCraftVis === "shaker" && (
                    <rect
                      x={lx + 42}
                      y={oy + T + 46}
                      width={Math.max(12, leafW - 84)}
                      height={Math.max(20, innerH - 92)}
                      fill="none"
                      stroke="#78716c"
                      strokeWidth={6}
                    />
                  )}
                  {doorCraftVis === "louver" &&
                    Array.from({ length: 12 }).map((_, lvi) => (
                      <line
                        key={`clv-${lvi}`}
                        x1={lx + 32}
                        y1={oy + T + 46 + ((innerH - 92) * (lvi + 0.5)) / 12}
                        x2={lx + leafW - 32}
                        y2={oy + T + 46 + ((innerH - 92) * (lvi + 0.5)) / 12}
                        stroke="#6b6257"
                        strokeWidth={9}
                      />
                    ))}
                  {handleCraft === "gola_profile" && (
                    <rect
                      x={isLeftHinge ? lx + leafW - 18 : lx + 4}
                      y={oy + T + 10}
                      width={14}
                      height={innerH - 20}
                      fill="#b89b6a"
                    />
                  )}
                  {handleCraft === "classic_handle" && (
                    <line
                      x1={hx}
                      y1={hy - 70}
                      x2={hx}
                      y2={hy + 70}
                      stroke="#4b4640"
                      strokeWidth={11}
                      strokeLinecap="round"
                    />
                  )}
                </g>
              );
            });
          })()}
        </g>
      ) : null}

      {/* Interior zones (dividers, shelves, rods, drawers, appliance niches) */}
      {!gridLayout && bayLayouts.map(({ zone, x, w, idx }) => {
        const yTop = oy + T;
        const yBot = oy + H - kick - T;
        const drawers = zone.drawers ?? (zone.kind === "drawers" ? 3 : 0);
        const drawerH = drawers > 0 ? Math.min(innerH * 0.52, drawers * 185) / drawers : 0;
        const drawerZoneH = drawers * drawerH;
        const shelves =
          zone.shelves ??
          (zone.kind === "shoe_rack"
            ? 6
            : zone.kind === "hanging_long" || zone.kind === "hanging_double"
            ? 1
            : zone.kind === "tv_niche"
            ? 1
            : 3);
        const rods =
          zone.hangingRods ?? (zone.kind === "hanging_double" ? 2 : zone.kind === "hanging_long" ? 1 : 0);
        const availH = Math.max(120, innerH - drawerZoneH);

        return (
          <g key={zone.id}>
            {/* Right divider */}
            {idx < bayLayouts.length - 1 && (
              <rect x={x + w} y={yTop} width={T} height={innerH} fill={spec.carcassColor} stroke="#6d6458" strokeWidth={4} />
            )}

            {/* Drawers at bottom of bay */}
            {Array.from({ length: drawers }).map((_, di) => {
              const dy = yBot - (di + 1) * drawerH;
              return (
                <g key={`dr-${di}`}>
                  <rect
                    x={x + 8}
                    y={dy + 6}
                    width={Math.max(20, w - 16)}
                    height={Math.max(20, drawerH - 12)}
                    fill={spec.doorColor}
                    stroke="#6d6458"
                    strokeWidth={4}
                    rx={3}
                  />
                  <line
                    x1={x + w * 0.36}
                    y1={dy + drawerH * 0.42}
                    x2={x + w * 0.64}
                    y2={dy + drawerH * 0.42}
                    stroke="#5a5248"
                    strokeWidth={8}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}

            {/* Shelves */}
            {Array.from({ length: shelves }).map((_, si) => {
              let sy: number;
              if (zone.kind === "hanging_long" || zone.kind === "hanging_double") {
                sy = yTop + 360 + si * 320;
              } else if (zone.kind === "tv_niche") {
                sy = yTop + 400 + si * 300;
              } else {
                sy = yTop + (availH * (si + 1)) / (shelves + 1);
              }
              sy = Math.max(yTop + 80, Math.min(yBot - drawerZoneH - 40, sy));
              return (
                <rect
                  key={`sh-${si}`}
                  x={x + 2}
                  y={sy}
                  width={Math.max(10, w - 4)}
                  height={T}
                  fill={spec.carcassColor}
                  stroke="#6d6458"
                  strokeWidth={3}
                />
              );
            })}

            {/* Hanging rods */}
            {Array.from({ length: rods }).map((_, ri) => {
              const ry =
                ri === 0
                  ? yTop + 450
                  : yTop + 450 + Math.max(360, (availH - 450) * 0.52);
              return (
                <g key={`rd-${ri}`}>
                  <line
                    x1={x + 14}
                    y1={Math.min(yBot - drawerZoneH - 80, ry)}
                    x2={x + w - 14}
                    y2={Math.min(yBot - drawerZoneH - 80, ry)}
                    stroke="#6b7280"
                    strokeWidth={14}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}

            {/* TV or Appliance niche indicator */}
            {(zone.kind === "tv_niche" || zone.kind === "appliance_bay") && (
              <g>
                <rect
                  x={x + w * 0.12}
                  y={yTop + Math.max(460, availH * 0.34)}
                  width={w * 0.76}
                  height={Math.min(620, availH * 0.44)}
                  fill="#2c3036"
                  fillOpacity={0.85}
                  rx={12}
                />
                <text
                  x={x + w / 2}
                  y={yTop + Math.max(460, availH * 0.34) + Math.min(620, availH * 0.44) / 2 + fontSize * 0.3}
                  textAnchor="middle"
                  fontSize={fontSize * 0.85}
                  fill="#f3f4f6"
                >
                  {zone.kind === "tv_niche" ? "TV" : (zone.applianceLabel || "APP").toUpperCase()}
                </text>
              </g>
            )}

            {/* Closed door overlay (semi-transparent glass when glass_alu / fluted_glass) */}
            {showClosedDoors &&
              spec.doorStyle !== "sliding" &&
              zone.kind !== "open_display" &&
              zone.kind !== "tv_niche" &&
              !(spec.kind === "kitchen_base" && zone.kind === "drawers") && (() => {
                const leafCount = zone.doorCount ?? (w <= 580 ? 1 : 2);
                const leafW = (w - (leafCount + 1) * 6) / leafCount;
                const isGlass = isFlutedGlassDoor(spec.doorStyle);
                const handleless = isHandlelessDoor(spec.doorStyle);
                return Array.from({ length: leafCount }).map((_, li) => {
                  const lx = x + 6 + li * (leafW + 6);
                  const hx = leafCount === 2 ? lx + (li === 0 ? leafW - 36 : 36) : lx + leafW - 36;
                  const hy = spec.kind === "kitchen_wall" ? yBot - 160 : yTop + innerH * 0.48;
                  return (
                    <g key={`drleaf-${li}`}>
                      <rect
                        x={lx}
                        y={yTop + 4}
                        width={leafW}
                        height={innerH - 8}
                        fill={isGlass ? "#93a5b1" : spec.doorColor}
                        fillOpacity={isGlass ? 0.38 : 0.94}
                        stroke={isGlass ? "#3b4046" : "#6b6257"}
                        strokeWidth={isGlass ? 10 : 5}
                        rx={3}
                      />
                      {spec.doorStyle === "fluted_glass" &&
                        Array.from({ length: 6 }).map((_, fi) => (
                          <line
                            key={`fl-${fi}`}
                            x1={lx + ((fi + 1) * leafW) / 7}
                            y1={yTop + 14}
                            x2={lx + ((fi + 1) * leafW) / 7}
                            y2={yTop + innerH - 14}
                            stroke="#e2e8f0"
                            strokeWidth={4}
                            opacity={0.75}
                          />
                        ))}
                      {spec.doorStyle === "shaker" && (
                        <rect
                          x={lx + 42}
                          y={yTop + 46}
                          width={Math.max(10, leafW - 84)}
                          height={Math.max(20, innerH - 92)}
                          fill="none"
                          stroke="#8d8376"
                          strokeWidth={4}
                        />
                      )}
                      {!handleless && (
                        <line
                          x1={hx}
                          y1={hy - 70}
                          x2={hx}
                          y2={hy + 70}
                          stroke="#4b4640"
                          strokeWidth={11}
                          strokeLinecap="round"
                        />
                      )}
                    </g>
                  );
                });
              })()}

            {/* Stage 11: Animated Open-Door Swing Indicator in SVG Elevation */}
            {doorsOpen && spec.doorStyle !== "open" && zone.kind !== "open_display" && zone.kind !== "tv_niche" && (
              <g opacity={0.7}>
                <polygon
                  points={`${x + 4},${yTop + 8} ${x + 56},${yTop - 36} ${x + 56},${yBot + 24} ${x + 4},${yBot - 8}`}
                  fill={spec.doorColor}
                  stroke="#2563EB"
                  strokeWidth={6}
                />
                {drawers > 0 && (
                  <rect
                    x={x + 18}
                    y={yBot - drawerZoneH + 10}
                    width={Math.max(20, w - 36)}
                    height={Math.max(20, drawerZoneH - 20)}
                    fill="#DBEAFE"
                    fillOpacity={0.35}
                    stroke="#2563EB"
                    strokeWidth={6}
                    strokeDasharray="16 10"
                  />
                )}
              </g>
            )}
          </g>
        );
      })}

      {/* Sliding doors overlay */}
      {showClosedDoors && spec.doorStyle === "sliding" && (() => {
        const leaves = W >= 2400 ? 3 : 2;
        const leafW = innerW / leaves + 18;
        return Array.from({ length: leaves }).map((_, li) => {
          const lx = ox + T + li * ((innerW - leafW) / Math.max(1, leaves - 1));
          return (
            <g key={`sl-${li}`}>
              <rect
                x={lx}
                y={oy + T + 8}
                width={leafW}
                height={innerH - 16}
                fill={spec.doorColor}
                fillOpacity={0.92}
                stroke="#5f574d"
                strokeWidth={7}
              />
              <line
                x1={lx + (li === 0 ? 40 : leafW - 40)}
                y1={oy + H * 0.44}
                x2={lx + (li === 0 ? 40 : leafW - 40)}
                y2={oy + H * 0.56}
                stroke="#4b4640"
                strokeWidth={10}
                strokeLinecap="round"
              />
            </g>
          );
        });
      })()}

      {/* Stage 11: Interior Sensor LED Strip glow bar */}
      {spec.interiorLed && (
        <rect
          x={ox + T + 18}
          y={oy + T + 6}
          width={Math.max(40, innerW - 36)}
          height={18}
          fill="#FDE047"
          stroke="#CA8A04"
          strokeWidth={3}
          rx={6}
        />
      )}

      {/* Stage 11: Ceiling-Beam Notch Cutout hatch at upper-right corner */}
      {spec.beamNotchMm && spec.beamNotchMm.widthMm >= 80 && spec.beamNotchMm.heightMm >= 80 && (
        <g>
          <rect
            x={ox + W - Math.min(W * 0.45, spec.beamNotchMm.widthMm)}
            y={oy}
            width={Math.min(W * 0.45, spec.beamNotchMm.widthMm)}
            height={Math.min(H * 0.35, spec.beamNotchMm.heightMm)}
            fill="#E2E8F0"
            stroke="#475569"
            strokeWidth={7}
            strokeDasharray="16 10"
          />
          <text
            x={ox + W - Math.min(W * 0.45, spec.beamNotchMm.widthMm) / 2}
            y={oy + Math.min(H * 0.35, spec.beamNotchMm.heightMm) / 2 + fontSize * 0.25}
            textAnchor="middle"
            fontSize={fontSize * 0.65}
            fontWeight={700}
            fill="#334155"
          >
            BEAM {spec.beamNotchMm.widthMm}×{spec.beamNotchMm.heightMm}
          </text>
        </g>
      )}

      {/* Stage 11: L-Shaped Corner Return Wing badge */}
      {spec.cornerWingMm && spec.cornerWingMm >= 600 && (
        <g>
          <rect
            x={spec.cornerWingSide === "left" ? ox - 110 : ox + W + 14}
            y={oy + H * 0.2}
            width={96}
            height={H * 0.6}
            fill="#DBEAFE"
            stroke="#2563EB"
            strokeWidth={6}
            rx={8}
          />
          <text
            x={spec.cornerWingSide === "left" ? ox - 62 : ox + W + 62}
            y={oy + H * 0.5}
            textAnchor="middle"
            fontSize={fontSize * 0.62}
            fontWeight={700}
            fill="#1D4ED8"
            transform={`rotate(90 ${spec.cornerWingSide === "left" ? ox - 62 : ox + W + 62} ${oy + H * 0.5})`}
          >
            L +{spec.cornerWingMm}mm
          </text>
        </g>
      )}

      {/* Top Width Dimension */}
      <line x1={ox} y1={oy - 70} x2={ox + W} y2={oy - 70} stroke="#3b523e" strokeWidth={5} />
      <line x1={ox} y1={oy - 95} x2={ox} y2={oy - 45} stroke="#3b523e" strokeWidth={5} />
      <line x1={ox + W} y1={oy - 95} x2={ox + W} y2={oy - 45} stroke="#3b523e" strokeWidth={5} />
      <text x={ox + W / 2} y={oy - 95} textAnchor="middle" fontSize={fontSize} fontWeight={600} fill="#2d3b2e">
        {fmtLen(W / 1000, units)}
      </text>

      {/* Right Height Dimension */}
      <line x1={ox + W + 75} y1={oy} x2={ox + W + 75} y2={oy + H} stroke="#3b523e" strokeWidth={5} />
      <line x1={ox + W + 50} y1={oy} x2={ox + W + 100} y2={oy} stroke="#3b523e" strokeWidth={5} />
      <line x1={ox + W + 50} y1={oy + H} x2={ox + W + 100} y2={oy + H} stroke="#3b523e" strokeWidth={5} />
      <text
        x={ox + W + 115}
        y={oy + H / 2}
        textAnchor="middle"
        fontSize={fontSize}
        fontWeight={600}
        fill="#2d3b2e"
        transform={`rotate(90 ${ox + W + 115} ${oy + H / 2})`}
      >
        {fmtLen(H / 1000, units)}
      </text>
    </svg>
  );
}

/** 2D Cut-Sheet SVG Visualizer showing nested panels, grain-lock indicators, and reusable offcuts. */
function CutSheetSvg({ sheet }: { sheet: CutSheet }) {
  const pad = 45;
  const vbW = sheet.boardWidthMm + pad * 2;
  const vbH = sheet.boardLengthMm + pad * 2;

  return (
    <svg
      className="cab-sheet-svg"
      viewBox={`0 0 ${vbW} ${vbH}`}
      role="img"
      aria-label={`Sheet #${sheet.sheetIndex} ${sheet.boardWidthMm}x${sheet.boardLengthMm}mm`}
    >
      {/* Raw sheet background */}
      <rect
        x={pad}
        y={pad}
        width={sheet.boardWidthMm}
        height={sheet.boardLengthMm}
        fill="#f2ede4"
        stroke="#5a5248"
        strokeWidth={6}
      />

      {/* Reusable offcuts (dashed green) */}
      {sheet.offcuts.map((o, i) => (
        <g key={`off-${i}`}>
          <rect
            x={pad + o.xMm}
            y={pad + o.yMm}
            width={o.widthMm}
            height={o.lengthMm}
            fill="#dcfce7"
            fillOpacity={0.55}
            stroke="#15803d"
            strokeWidth={4}
            strokeDasharray="16 10"
          />
          {o.widthMm >= 180 && o.lengthMm >= 160 && (
            <text
              x={pad + o.xMm + o.widthMm / 2}
              y={pad + o.yMm + o.lengthMm / 2 + 12}
              textAnchor="middle"
              fontSize={32}
              fill="#166534"
            >
              {o.widthMm}×{o.lengthMm}
            </text>
          )}
        </g>
      ))}

      {/* Nested panel parts */}
      {sheet.placements.map((p, i) => {
        const fontSize = Math.max(24, Math.min(44, Math.min(p.widthMm, p.lengthMm) * 0.17));
        const fill =
          p.role === "door" || p.role === "drawer_front"
            ? "#d9e7dc"
            : p.role === "back" || p.role === "drawer_bottom"
            ? "#e3e8ee"
            : "#ecd9bf";
        return (
          <g key={`${p.partId}-${p.instanceIndex}-${i}`}>
            <rect
              x={pad + p.xMm}
              y={pad + p.yMm}
              width={p.widthMm}
              height={p.lengthMm}
              fill={fill}
              stroke="#3b362f"
              strokeWidth={4}
            />
            {p.widthMm >= 110 && p.lengthMm >= 110 && (
              <>
                <text
                  x={pad + p.xMm + p.widthMm / 2}
                  y={pad + p.yMm + p.lengthMm / 2 - fontSize * 0.15}
                  textAnchor="middle"
                  fontSize={fontSize}
                  fontWeight={600}
                  fill="#241e18"
                >
                  {p.role.toUpperCase()}
                  {p.grainLock ? " [G]" : p.rotated ? " [R]" : ""}
                </text>
                <text
                  x={pad + p.xMm + p.widthMm / 2}
                  y={pad + p.yMm + p.lengthMm / 2 + fontSize * 0.95}
                  textAnchor="middle"
                  fontSize={fontSize * 0.82}
                  fill="#524a42"
                >
                  {p.widthMm}×{p.lengthMm}
                </text>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function CabinetStudio({ fp, design, lang, locked, onSave, onPreview, doorsOpen: controlledDoorsOpen, onToggleDoorsOpen, mepPoints, onFocusCabinet, onFocusPoint3D }: Props) {
  const { user, openAuthModal } = useAuth();
  const isGuest = !user;
  const units = unitsOf(design);
  const initialSettings = useMemo<CabinetSettings>(
    () =>
      design.cabinets
        ? structuredClone(design.cabinets)
        : { items: [], boardFormatId: "std_1220x2440", kerfMm: 3, minOffcutMm: 150 },
    [design.cabinets],
  );

  const [draft, setDraft] = useState<CabinetSettings>(initialSettings);
  const [selectedId, setSelectedId] = useState<string>(initialSettings.items[0]?.id ?? "");
  const [subTab, setSubTab] = useState<SubTab>("design");
  const [peekInside, setPeekInside] = useState(true);
  const [localDoorsOpen, setLocalDoorsOpen] = useState(false); // Stage 11
  const doorsOpen = controlledDoorsOpen ?? localDoorsOpen;
  const toggleDoorsOpen = () => {
    const next = !doorsOpen;
    setLocalDoorsOpen(next);
    onToggleDoorsOpen?.(next);
  };
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [storageProfile, setStorageProfile] = useState<StorageNeedProfile>(() =>
    defaultStorageNeedProfile(design.household),
  );
  const [activeKbCheckId, setActiveKbCheckId] = useState<string | null>(null);
  const chefHeightCm = draft.kitchenChefHeightCm ?? 165;

  const storageReport = useMemo(
    () =>
      auditWholeHomeStorage({
        fp,
        cabinets: draft,
        placements: design.placements,
        household: design.household,
        profileOverrides: storageProfile,
      }),
    [fp, draft, design.placements, design.household, storageProfile],
  );

  const kbReport = useMemo(
    () =>
      auditKitchenBathLanding({
        fp,
        cabinets: draft,
        electric: design.electric,
        placements: design.placements,
        chefHeightCm,
        climateZone: design.climateZone,
      }),
    [fp, draft, design.electric, design.placements, chefHeightCm, design.climateZone],
  );

  // Sync live draft edits to the adjacent 3D viewport
  useEffect(() => {
    onPreview?.(draft);
  }, [draft, onPreview]);

  // Sync when switching designs or after external update
  const savingSelfRef = useRef(false);
  const savedKey = JSON.stringify(design.cabinets ?? null);
  useEffect(() => {
    const next = design.cabinets
      ? structuredClone(design.cabinets)
      : { items: [], boardFormatId: "std_1220x2440", kerfMm: 3, minOffcutMm: 150 };
    setDraft(next);
    setSelectedId((prev) => (next.items.some((c) => c.id === prev) ? prev : (next.items[0]?.id ?? "")));
    if (savingSelfRef.current) {
      savingSelfRef.current = false;
    } else {
      setSaveState("idle");
    }
  }, [design.id, design.floorplanRevision, savedKey]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(initialSettings), [draft, initialSettings]);
  const bom = useMemo(() => buildCabinetBom(draft, design.market), [draft, design.market]);
  const selected = useMemo(
    () => draft.items.find((c) => c.id === selectedId) ?? draft.items[0] ?? null,
    [draft.items, selectedId],
  );
  const selectedDec = useMemo(() => (selected ? decomposeCabinet(selected) : null), [selected]);
  const activeGrid = useMemo(
    () => (selected ? selected.customGrid ?? initCabinetGrid(selected) : null),
    [selected],
  );
  const activeGridLeaves = useMemo(
    () => (activeGrid ? listGridLeafCells(activeGrid) : []),
    [activeGrid],
  );
  const effectiveCellId =
    selectedCellId && activeGridLeaves.some((c) => c.id === selectedCellId)
      ? selectedCellId
      : activeGridLeaves[0]?.id ?? null;
  const selectedCell = activeGridLeaves.find((c) => c.id === effectiveCellId) ?? null;
  const craftBomSummary = useMemo(() => summarizeCabinetCraftBom(bom), [bom]);

  const applyGridEdit = (updater: (root: CabinetGridNode, cellId: string) => CabinetGridNode) => {
    if (!selected || !activeGrid || !effectiveCellId) return;
    const nextGrid = updater(activeGrid, effectiveCellId);
    const nextLeaves = listGridLeafCells(nextGrid);
    updateSelected({ customGrid: nextGrid });
    if (!nextLeaves.some((l) => l.id === effectiveCellId)) {
      setSelectedCellId(nextLeaves[0]?.id ?? null);
    }
  };

  const updateSelected = (patch: Partial<CabinetSpec>) => {
    if (!selected) return;
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((c) => (c.id === selected.id ? { ...c, ...patch } : c)),
    }));
    setSaveState("idle");
  };

  const updateZone = (zoneId: string, patch: Partial<ZoneConfig>) => {
    if (!selected) return;
    updateSelected({
      zones: selected.zones.map((z) => (z.id === zoneId ? { ...z, ...patch } : z)),
    });
  };

  const addZone = () => {
    if (!selected || selected.zones.length >= 6) return;
    const nextIdx = selected.zones.length + 1;
    updateSelected({
      zones: [...selected.zones, { id: `z${Date.now().toString(36).slice(-4)}${nextIdx}`, kind: "shelves", widthRatio: 1, shelves: 3 }],
    });
  };

  const removeZone = (zoneId: string) => {
    if (!selected || selected.zones.length <= 1) return;
    updateSelected({ zones: selected.zones.filter((z) => z.id !== zoneId) });
  };

  // Stage 11: Zone reorder (up/down)
  const moveZone = (index: number, direction: "up" | "down") => {
    if (!selected) return;
    updateSelected({ zones: reorderCabinetZones(selected.zones, index, direction) });
  };

  const addFromPreset = (presetId: string) => {
    if (!presetId) return;
    const id = `cab-${Date.now().toString(36).slice(-5)}`;
    const preset = CABINET_PRESETS.find((p) => p.id === presetId);
    const matchingRoom = preset
      ? fp.rooms.find((r) => preset.roomKinds.includes(r.kind)) ?? fp.rooms[0]
      : fp.rooms[0];
    const placed =
      preset && matchingRoom
        ? placeCabinetOnBestWall(matchingRoom, fp, {
            kind: preset.kind,
            depthMm: preset.defaults.depthMm,
            maxWidthMm: preset.defaults.widthMm,
            placements: design.placements,
            existingCabinets: draft.items,
          })
        : null;
    const nextItem = createCabinetFromPreset(presetId, {
      id,
      ...(matchingRoom ? { roomId: matchingRoom.id } : {}),
      ...(placed
        ? {
            widthMm: placed.widthMm,
            worldPos: placed.worldPos,
            ...(placed.recommendedDoorStyle ? { doorStyle: placed.recommendedDoorStyle } : {}),
          }
        : {}),
    });
    setDraft((prev) => ({ ...prev, items: [...prev.items, nextItem] }));
    setSelectedId(id);
    setSaveState("idle");
    onFocusCabinet?.(nextItem);
  };

  const duplicateSelected = () => {
    if (!selected || draft.items.length >= 24) return;
    const id = `cab-${Date.now().toString(36).slice(-5)}`;
    const room = selected.roomId ? fp.rooms.find((r) => r.id === selected.roomId) : undefined;
    const placed = room
      ? placeCabinetOnBestWall(room, fp, {
          kind: selected.kind,
          depthMm: selected.depthMm,
          maxWidthMm: selected.widthMm,
          placements: design.placements,
          existingCabinets: draft.items,
        })
      : null;
    const copy: CabinetSpec = {
      ...structuredClone(selected),
      id,
      name: selected.name ? `${selected.name} 2` : undefined,
      ...(placed
        ? {
            widthMm: placed.widthMm,
            worldPos: placed.worldPos,
            ...(placed.recommendedDoorStyle ? { doorStyle: placed.recommendedDoorStyle } : {}),
          }
        : {}),
    };
    setDraft((prev) => ({ ...prev, items: [...prev.items, copy] }));
    setSelectedId(id);
    setSaveState("idle");
  };

  const removeSelected = () => {
    if (!selected) return;
    const remaining = draft.items.filter((c) => c.id !== selected.id);
    setDraft((prev) => ({ ...prev, items: remaining }));
    setSelectedId(remaining[0]?.id ?? "");
    setSaveState("idle");
  };

  const autoGenerate = () => {
    const suggested = suggestCabinetsForFloorplan(fp, design.electric?.ceilingH ?? 2.6, {
      placements: design.placements,
    });
    setDraft(suggested);
    setSelectedId(suggested.items[0]?.id ?? "");
    setActiveSheetIdx(0);
    setSaveState("idle");
  };

  const handleSave = async () => {
    if (locked) return;
    savingSelfRef.current = true;
    setSaveState("saving");
    const ok = await onSave(draft);
    if (!ok) savingSelfRef.current = false;
    setSaveState(ok ? "saved" : "error");
  };

  const roomName = (roomId?: string) => fp.rooms.find((r) => r.id === roomId)?.name[lang];
  const curCode = bom.cost.currency;
  const fmtLocal = (cny: number) => money(curCode, cny * bom.cost.perCny);
  const activeSheet = bom.layout.sheets[Math.min(activeSheetIdx, Math.max(0, bom.layout.sheets.length - 1))];

  const headerStatus: PanelStatus =
    saveState === "saving" ? "saving" : saveState === "saved" ? "saved" : saveState === "error" ? "error" : dirty ? "unsaved" : "idle";

  return (
    <div className="cab-studio">
      {/* Top Toolbar */}
      <div className="soft-card cab-toolbar">
        <PanelHeader
          title={C.studioTitle[lang]}
          subtitle={C.studioSub[lang]}
          status={headerStatus}
          lang={lang}
          actions={
            <button
              type="button"
              className="btn-pill primary small"
              disabled={locked || saveState === "saving" || !dirty}
              onClick={() => void handleSave()}
            >
              {saveState === "saving" ? C.saving[lang] : C.save[lang]}
            </button>
          }
        />
        <SegmentedTabs
          value={subTab}
          onChange={setSubTab}
          ariaLabel={C.studioTitle[lang]}
          compact
          columns={2}
          items={[
            { id: "design", label: C.tabDesign[lang] },
            { id: "storage_kb", label: C.tabStorageKb[lang] },
            { id: "cost", label: C.tabCost[lang] },
            { id: "cutlist", label: C.tabCutlist[lang] },
          ]}
        />
        <div className="cab-actions">
          <button type="button" className="btn-pill ghost small" disabled={locked} onClick={autoGenerate}>
            ✨ {C.autoSuggest[lang]}
          </button>
          <select
            className="cab-preset-select"
            value=""
            disabled={locked || draft.items.length >= 24}
            aria-label={C.addPreset[lang]}
            onChange={(e) => addFromPreset(e.target.value)}
          >
            <option value="" disabled>
              {C.addPreset[lang]}
            </option>
            {CABINET_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label[lang]}
              </option>
            ))}
          </select>
        </div>

        {/* Item #161: Quick-add strip for the 4 Wave 3 living cabinets + live storage ratio pill */}
        <div className="cab-quick-living" data-testid="cab-quick-living">
          <div className="cab-quick-living-pills">
            {[
              { id: "sideboard_waterbar_1800", zh: "+ 餐边水吧柜", en: "+ Sideboard" },
              { id: "balcony_laundry_1800", zh: "+ 阳台家政柜", en: "+ Laundry Unit" },
              { id: "bath_vanity_1000", zh: "+ 浴室镜柜", en: "+ Bath Vanity" },
              { id: "bay_window_desk_1800", zh: "+ 飘窗书桌柜", en: "+ Bay Desk" },
            ].map((q) => (
              <button
                key={q.id}
                type="button"
                className="scope-chip"
                data-testid={`cab-quick-add-${q.id}`}
                disabled={locked || draft.items.length >= 24}
                onClick={() => addFromPreset(q.id)}
              >
                {lang === "en" ? q.en : q.zh}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`cab-storage-mini-pill${storageReport.meetsGoldenRatio ? " ok" : " warn"}`}
            data-testid="cab-storage-ratio-pill"
            onClick={() => setSubTab("storage_kb")}
          >
            <span>{storageReport.totalEffectiveVolumeM3} m³</span>
            <b>
              {lang === "en" ? "Storage" : "储物率"} {storageReport.storageRatioPct}%
            </b>
          </button>
        </div>

        {/* Cabinet Strip */}
        {draft.items.length > 0 && (
          <div className="cab-pills">
            {draft.items.map((c) => {
              const rName = roomName(c.roomId);
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`scope-chip${selected?.id === c.id ? " active" : ""}`}
                  onClick={() => {
                    setSelectedId(c.id);
                    onFocusCabinet?.(c);
                  }}
                >
                  {c.name || CABINET_KIND_LABEL[c.kind][lang]}
                  {rName ? ` · ${rName}` : ""} · {fmtLen(c.widthMm / 1000, units)}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* TAB 2: WHOLE-HOME STORAGE VOLUME & KITCHEN/BATH ERGONOMICS AUDIT (always accessible even before adding cabinets) */}
      {subTab === "storage_kb" && (
        <div className="cab-storage-kb-stack" data-testid="cab-storage-kb-panel">
          {/* Whole-Home Storage Volume & Ratio Audit Card */}
          <div className="soft-card cab-storage-card" data-testid="storage-audit-card">
            <div className="row-between">
              <div>
                <h4 className="serif">{C.storageTitle[lang]}</h4>
                <small className="muted">
                  {lang === "en"
                    ? `Net floor area ${storageReport.usableAreaM2} m² · Golden target ≥ ${storageReport.goldenTargetPct}%`
                    : `套内面积 ${storageReport.usableAreaM2} ㎡ · 行业储物黄金线 ≥ ${storageReport.goldenTargetPct}%`}
                </small>
              </div>
              <span className={`chip ${storageReport.meetsGoldenRatio ? "ok" : "warn"}`} data-testid="storage-grade-chip">
                {storageReport.gradeLabel[lang]}
              </span>
            </div>

            <div className="cab-storage-kpis">
              <div className="tiling-kpi">
                <span className="muted tiny">{lang === "en" ? "Effective Volume" : "全屋有效收纳容积"}</span>
                <b data-testid="storage-effective-m3">{storageReport.totalEffectiveVolumeM3} m³</b>
              </div>
              <div className="tiling-kpi">
                <span className="muted tiny">{lang === "en" ? "Family Need" : "家庭刚需容积"}</span>
                <b>{storageReport.totalRequiredVolumeM3} m³</b>
              </div>
              <div className="tiling-kpi">
                <span className="muted tiny">{lang === "en" ? "Storage Ratio" : "套内储物率"}</span>
                <b style={{ color: storageReport.meetsGoldenRatio ? "#059669" : "#D97706" }} data-testid="storage-ratio-value">
                  {storageReport.storageRatioPct}%
                </b>
              </div>
            </div>

            {/* Household Storage Needs Controls */}
            <div className="cab-storage-inputs">
              <label className="cab-mini-num">
                <span>{lang === "en" ? "Adults" : "大人"}</span>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={storageProfile.adults}
                  onChange={(e) => setStorageProfile((p) => ({ ...p, adults: Number(e.target.value) || 1 }))}
                />
              </label>
              <label className="cab-mini-num">
                <span>{lang === "en" ? "Kids" : "小孩"}</span>
                <input
                  type="number"
                  min={0}
                  max={6}
                  value={storageProfile.kids}
                  onChange={(e) => setStorageProfile((p) => ({ ...p, kids: Math.max(0, Number(e.target.value) || 0) }))}
                />
              </label>
              <label className="cab-mini-num">
                <span>{lang === "en" ? "Shoes" : "鞋子(双)"}</span>
                <input
                  type="number"
                  min={6}
                  max={200}
                  step={2}
                  value={storageProfile.shoePairs}
                  onChange={(e) => setStorageProfile((p) => ({ ...p, shoePairs: Number(e.target.value) || 20 }))}
                />
              </label>
              <label className="cab-mini-num">
                <span>{lang === "en" ? "Bedding" : "被褥(套)"}</span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={storageProfile.seasonalBeddingSets}
                  onChange={(e) => setStorageProfile((p) => ({ ...p, seasonalBeddingSets: Number(e.target.value) || 4 }))}
                />
              </label>
              <label className="cab-mini-num">
                <span>{lang === "en" ? "Toy Bins" : "绘本玩具箱"}</span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={storageProfile.kidsBooksToyBins}
                  onChange={(e) => setStorageProfile((p) => ({ ...p, kidsBooksToyBins: Math.max(0, Number(e.target.value) || 0) }))}
                />
              </label>
            </div>

            {/* 5-Zone Progress Bars + One-Click Fill */}
            <div className="cab-storage-zones">
              {storageReport.categories.map((cat) => {
                const barTone = cat.status === "ok" ? "#059669" : cat.status === "tight" ? "#D97706" : "#DC2626";
                return (
                  <div key={cat.id} className="cab-storage-zone-row" data-testid={`storage-cat-${cat.id}`}>
                    <div className="row-between">
                      <b>{cat.label[lang]}</b>
                      <span className="tiny muted">
                        {cat.currentM3} / {cat.requiredM3} m³ ({cat.pct}%)
                      </span>
                    </div>
                    <div className="cab-progress-track">
                      <div
                        className="cab-progress-fill"
                        style={{ width: `${Math.min(100, cat.pct)}%`, background: barTone }}
                      />
                    </div>
                    {cat.status !== "ok" && (
                      <div className="row-between" style={{ marginTop: 4 }}>
                        <span className="tiny" style={{ color: barTone }}>
                          {lang === "en" ? `Short by ${cat.deficitM3} m³` : `紧缺 ${cat.deficitM3} m³`}
                        </span>
                        <button
                          type="button"
                          className="btn-pill ghost small"
                          disabled={locked || draft.items.length >= 24}
                          data-testid={`storage-fill-${cat.id}`}
                          onClick={() => addFromPreset(cat.recommendedPresetId)}
                        >
                          + {cat.recommendedLabel[lang]}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Kitchen Golden High-Low Countertop + 7-Point Kitchen/Bath/Balcony Audit */}
          <div className="soft-card cab-kb-card" data-testid="kitchen-bath-audit-card">
            <div className="row-between">
              <div>
                <h4 className="serif">{C.kbTitle[lang]}</h4>
                <small className="muted">
                  {lang === "en"
                    ? "Click any item to smoothly fly the 3D camera directly to that kitchen/bath/balcony spot."
                    : "点击任意厨卫/阳台防坑专检项，3D 视口平滑飞镜定位到对应空间！"}
                </small>
              </div>
              <span className={`chip ${kbReport.score >= 85 ? "ok" : "warn"}`} data-testid="kb-audit-score">
                {kbReport.score}/100
              </span>
            </div>

            {/* Chef Height -> Golden High-Low Countertop Calculator */}
            <div className="cab-ergo-box" data-testid="kitchen-ergonomics-box">
              <div className="row-between">
                <label className="tiny" htmlFor="chef-height-input">
                  <b>{C.chefHeight[lang]}</b>
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <input
                    id="chef-height-input"
                    type="range"
                    min={145}
                    max={195}
                    step={1}
                    value={chefHeightCm}
                    data-testid="chef-height-slider"
                    onChange={(e) => {
                      const nextH = Number(e.target.value);
                      setDraft((prev) => ({ ...prev, kitchenChefHeightCm: nextH }));
                      setSaveState("idle");
                    }}
                  />
                  <b className="cab-ergo-height-val" data-testid="chef-height-val">{chefHeightCm} cm</b>
                </div>
              </div>

              <div className="cab-ergo-steps">
                <div className="cab-ergo-step high">
                  <span className="tiny muted">{lang === "en" ? "Prep / Sink High Zone" : "备菜 / 洗菜高台"}</span>
                  <strong data-testid="ergo-prep-cm">{kbReport.ergonomics.prepSinkRecommendedCm} cm</strong>
                  <small className="muted">({kbReport.ergonomics.prepSinkMinCm}–{kbReport.ergonomics.prepSinkMaxCm} cm)</small>
                </div>
                <div className="cab-ergo-diff">
                  <span>Δ {kbReport.ergonomics.stepDiffCm} cm</span>
                </div>
                <div className="cab-ergo-step low">
                  <span className="tiny muted">{lang === "en" ? "Cooking / Hob Low Zone" : "炒菜 / 灶台低台"}</span>
                  <strong data-testid="ergo-hob-cm">{kbReport.ergonomics.hobRecommendedCm} cm</strong>
                  <small className="muted">{lang === "en" ? "No shoulder lift" : "掂勺不架胳膊"}</small>
                </div>
                <div className="cab-ergo-step wall">
                  <span className="tiny muted">{lang === "en" ? "Wall Cab Bottom" : "吊柜底距地"}</span>
                  <strong>{kbReport.ergonomics.wallCabinetBottomCm} cm</strong>
                  <small className="muted">{lang === "en" ? "Anti-headbump" : "不碰头视线佳"}</small>
                </div>
              </div>

              <p className="tiny muted" style={{ margin: "6px 0 0" }}>{kbReport.ergonomics.explanation[lang]}</p>

              {draft.items.some((c) => c.kind === "kitchen_base") && (
                <button
                  type="button"
                  className="btn-pill ghost small"
                  disabled={locked}
                  style={{ marginTop: 6 }}
                  data-testid="apply-high-low-btn"
                  onClick={() => {
                    const targetCarcassMm = Math.max(720, Math.min(920, kbReport.ergonomics.hobRecommendedCm * 10 - 32));
                    const stepMm = kbReport.ergonomics.stepDiffCm * 10;
                    setDraft((prev) => ({
                      ...prev,
                      items: prev.items.map((c) =>
                        c.kind === "kitchen_base" ? { ...c, heightMm: targetCarcassMm, highLowStepMm: stepMm } : c,
                      ),
                    }));
                    setSaveState("idle");
                    const kbCab = draft.items.find((c) => c.kind === "kitchen_base");
                    if (kbCab) onFocusCabinet?.(kbCab);
                  }}
                >
                  ✨ {C.applyHighLow[lang]}
                </button>
              )}
            </div>

            {/* 7-Point Click-to-Fly Kitchen/Bath/Balcony Audit List */}
            <div className="cab-kb-list">
              {kbReport.checks.map((chk: KitchenBathCheckItem) => {
                const active = activeKbCheckId === chk.id;
                const tone = chk.status === "pass" ? "ok" : chk.status === "warn" ? "warn" : "risk";
                const color = chk.status === "risk" ? "#DC2626" : chk.status === "warn" ? "#D97706" : "#059669";
                return (
                  <button
                    key={chk.id}
                    type="button"
                    className={`kids-safety-card st-${chk.status}${active ? " active" : ""}`}
                    data-testid={`kb-check-${chk.id}`}
                    onClick={() => {
                      setActiveKbCheckId(chk.id);
                      onFocusPoint3D?.({
                        ...chk.focus3D,
                        label: chk.title[lang],
                        color,
                      });
                    }}
                  >
                    <div className="kids-safety-top">
                      <span className={`chip ${tone} kids-st-chip`}>
                        {chk.space === "kitchen"
                          ? lang === "en" ? "Kitchen" : "厨房"
                          : chk.space === "balcony"
                            ? lang === "en" ? "Balcony" : "阳台"
                            : lang === "en" ? "Bath" : "卫浴"}
                      </span>
                      <strong>{chk.title[lang]}</strong>
                      <span className="kids-fly-pill">{C.fly3d[lang]}</span>
                    </div>
                    <p className="kids-safety-sum">{chk.summary[lang]}</p>
                    <p className="kids-safety-detail muted tiny">{chk.detail[lang]}</p>
                    <span className="kids-std-ref">{chk.standardRef}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {subTab !== "storage_kb" && !draft.items.length ? (
        <div className="soft-card cab-empty">
          <p className="muted">{C.emptyHint[lang]}</p>
          <div className="cab-preset-grid">
            {CABINET_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="cab-preset-card"
                disabled={locked}
                onClick={() => addFromPreset(p.id)}
              >
                <b>{p.label[lang]}</b>
                <small className="muted">{p.blurb[lang]}</small>
              </button>
            ))}
          </div>
        </div>
      ) : subTab !== "storage_kb" ? (
        <>
          {/* TAB 1: DESIGN & ELEVATION */}
          {subTab === "design" && selected && selectedDec && (
            <div className="cab-design-grid">
              <div className="soft-card cab-preview-card">
                <div className="row-between">
                  <div>
                    <h4 className="serif">
                      {selected.name || CABINET_KIND_LABEL[selected.kind][lang]}
                    </h4>
                    <small className="muted">
                      {fmtDims([selected.widthMm / 1000, selected.depthMm / 1000, selected.heightMm / 1000], units)} ·{" "}
                      {fmtArea(selectedDec.projectionAreaM2, units)} → {fmtArea(selectedDec.expandedPanelAreaM2, units)} (
                      {selectedDec.expandedToProjectionRatio}×)
                    </small>
                  </div>
                  <div className="cab-inline-btns">
                    <button
                      type="button"
                      className={`btn-pill small ${doorsOpen ? "primary" : "ghost"}`}
                      aria-pressed={doorsOpen}
                      disabled={!isGuest && locked}
                      data-testid="cab-toggle-doors-anim"
                      onClick={() => {
                        if (isGuest) {
                          openAuthModal({
                            actionLabel: C.animOpenDoors[lang],
                            reason: "当前为未登录只读预览，请先登录后再互动展开定制柜门动画。",
                          });
                          return;
                        }
                        if (locked) return;
                        toggleDoorsOpen();
                      }}
                    >
                      {doorsOpen ? `⏹ ${C.animCloseDoors[lang]}` : `▶ ${C.animOpenDoors[lang]}`}
                    </button>
                    <button
                      type="button"
                      className="btn-pill ghost small"
                      disabled={!isGuest && locked}
                      onClick={() => {
                        if (isGuest) {
                          openAuthModal({
                            actionLabel: C.peekInside[lang],
                            reason: "当前为未登录只读预览，请先登录后再透视柜体内部格局。",
                          });
                          return;
                        }
                        if (locked) return;
                        setPeekInside((v) => !v);
                      }}
                    >
                      {peekInside ? C.showDoors[lang] : C.peekInside[lang]}
                    </button>
                    <button type="button" className="btn-pill ghost small" disabled={locked} onClick={duplicateSelected}>
                      {C.duplicate[lang]}
                    </button>
                    <button type="button" className="btn-pill ghost small danger" disabled={locked} onClick={removeSelected}>
                      {C.remove[lang]}
                    </button>
                  </div>
                </div>
                <CabinetElevationSvg
                  spec={selected}
                  units={units}
                  lang={lang}
                  peekInside={peekInside}
                  doorsOpen={doorsOpen}
                  activeGrid={activeGrid ?? undefined}
                  selectedCellId={effectiveCellId}
                  onSelectCell={(cid) => setSelectedCellId(cid)}
                />

                {/* Item #169: Interactive Free-Grid Editor + 4 Door Crafts + 4 Handle/Handleless Crafts + Live Foshan BOM */}
                <div className="cab-custom-grid-editor" data-testid="cab-custom-grid-editor">
                  <div className="row-between">
                    <div>
                      <b className="tiny">
                        {lang === "en" ? "Interactive Free-Grid Interior" : "自由分格 & 内部功能件（点击上方立面格位编辑）"}
                      </b>
                      {selectedCell && (
                        <small className="muted" style={{ marginLeft: 8 }}>
                          {lang === "en" ? "Selected:" : "当前格:"} {GRID_CELL_CONTENT_LABEL[selectedCell.content][lang]}
                          {selectedCell.ledStrip ? " · LED 3000K" : ""}
                        </small>
                      )}
                    </div>
                    {selected.customGrid && (
                      <button
                        type="button"
                        className="lighting-link-btn tiny"
                        disabled={locked}
                        data-testid="grid-reset"
                        onClick={() => updateSelected({ customGrid: undefined })}
                      >
                        {lang === "en" ? "Reset grid" : "还原默认分格"}
                      </button>
                    )}
                  </div>

                  <div className="cab-grid-toolbar" data-testid="cab-grid-toolbar">
                    <button
                      type="button"
                      className="scope-chip"
                      disabled={locked || !effectiveCellId}
                      data-testid="grid-split-h"
                      onClick={() => applyGridEdit((root, cid) => splitGridCellHorizontal(root, cid))}
                    >
                      ➖ {lang === "en" ? "Add Shelf (H)" : "水平加层板"}
                    </button>
                    <button
                      type="button"
                      className="scope-chip"
                      disabled={locked || !effectiveCellId}
                      data-testid="grid-split-v"
                      onClick={() => applyGridEdit((root, cid) => splitGridCellVertical(root, cid))}
                    >
                      ｜ {lang === "en" ? "Add Divider (V)" : "竖向加隔板"}
                    </button>
                    <button
                      type="button"
                      className={`scope-chip${selectedCell?.content === "drawers" && selectedCell.drawerCount === 2 ? " active" : ""}`}
                      disabled={locked || !effectiveCellId}
                      data-testid="grid-set-drawers-2"
                      onClick={() => applyGridEdit((root, cid) => setGridCellContent(root, cid, "drawers", { drawerCount: 2 }))}
                    >
                      🗄️ {lang === "en" ? "2 Drawers" : "2抽屉组"}
                    </button>
                    <button
                      type="button"
                      className={`scope-chip${selectedCell?.content === "drawers" && (selectedCell.drawerCount ?? 3) === 3 ? " active" : ""}`}
                      disabled={locked || !effectiveCellId}
                      data-testid="grid-set-drawers-3"
                      onClick={() => applyGridEdit((root, cid) => setGridCellContent(root, cid, "drawers", { drawerCount: 3 }))}
                    >
                      🗄️ {lang === "en" ? "3 Drawers" : "3抽屉组"}
                    </button>
                    <button
                      type="button"
                      className={`scope-chip${selectedCell?.content === "hanging_long" ? " active" : ""}`}
                      disabled={locked || !effectiveCellId}
                      data-testid="grid-set-hanging-long"
                      onClick={() => applyGridEdit((root, cid) => setGridCellContent(root, cid, "hanging_long"))}
                    >
                      🧥 {lang === "en" ? "Long Hang" : "长衣挂杆"}
                    </button>
                    <button
                      type="button"
                      className={`scope-chip${selectedCell?.content === "hanging_short" ? " active" : ""}`}
                      disabled={locked || !effectiveCellId}
                      data-testid="grid-set-hanging-short"
                      onClick={() => applyGridEdit((root, cid) => setGridCellContent(root, cid, "hanging_short"))}
                    >
                      👔 {lang === "en" ? "Short Hang" : "短衣挂杆"}
                    </button>
                    <button
                      type="button"
                      className={`scope-chip${selectedCell?.content === "trouser_rack" ? " active" : ""}`}
                      disabled={locked || !effectiveCellId}
                      data-testid="grid-set-trouser-rack"
                      onClick={() => applyGridEdit((root, cid) => setGridCellContent(root, cid, "trouser_rack"))}
                    >
                      👖 {lang === "en" ? "Trouser Rack" : "抽拉裤架"}
                    </button>
                    <button
                      type="button"
                      className={`scope-chip${selectedCell?.ledStrip ? " active" : ""}`}
                      disabled={locked || !effectiveCellId}
                      data-testid="grid-toggle-led"
                      onClick={() => applyGridEdit((root, cid) => toggleGridCellLed(root, cid))}
                    >
                      💡 {lang === "en" ? "3000K LED" : "感应灯带"}
                    </button>
                    <button
                      type="button"
                      className="scope-chip"
                      disabled={locked || !effectiveCellId || activeGridLeaves.length <= 1}
                      data-testid="grid-merge-cell"
                      onClick={() => applyGridEdit((root, cid) => mergeGridCell(root, cid))}
                    >
                      ⊞ {lang === "en" ? "Merge Cell" : "合并格位"}
                    </button>
                  </div>

                  {/* 4 Featured Door Panel Crafts */}
                  <div className="cab-craft-section">
                    <span className="tiny muted" style={{ fontWeight: 600 }}>
                      {lang === "en" ? "4 Door Panel Crafts (Live 3D)" : "4 种门板造型（3D 实时立体呈现）"}
                    </span>
                    <div className="cab-craft-grid" data-testid="cab-door-craft-grid">
                      {FEATURED_DOOR_CRAFTS.map((dc) => {
                        const meta = DOOR_CRAFT_META[dc];
                        const active = resolveDoorCraftVisual(selected.doorStyle) === dc;
                        return (
                          <button
                            key={dc}
                            type="button"
                            className={`cab-craft-card${active ? " active" : ""}`}
                            aria-pressed={active}
                            disabled={locked}
                            data-testid={`door-craft-${dc}`}
                            onClick={() => updateSelected({ doorStyle: dc as DoorStyle })}
                          >
                            <b>{meta.shortLabel[lang]}</b>
                            <small className="muted tiny">{meta.surchargeNote[lang]}</small>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 3 Handleless Crafts + Classic Handle */}
                  <div className="cab-craft-section">
                    <span className="tiny muted" style={{ fontWeight: 600 }}>
                      {lang === "en" ? "Handleless & Pull Craft (BOM Sync)" : "3 种无拉手工艺 & 明装拉手（同步报价）"}
                    </span>
                    <div className="cab-craft-grid" data-testid="cab-handle-craft-grid">
                      {HANDLE_CRAFTS.map((hc) => {
                        const meta = HANDLE_CRAFT_META[hc];
                        const active = resolveHandleCraft(selected) === hc;
                        return (
                          <button
                            key={hc}
                            type="button"
                            className={`cab-craft-card${active ? " active" : ""}`}
                            aria-pressed={active}
                            disabled={locked}
                            data-testid={`handle-craft-${hc}`}
                            onClick={() => updateSelected({ handleCraft: hc as HandleCraft })}
                          >
                            <b>{meta.shortLabel[lang]}</b>
                            <small className="muted tiny">{meta.costHint[lang]}</small>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Real-time Foshan Factory Cutlist BOM Sync Strip */}
                  <div className="cab-live-bom-strip" data-testid="cab-live-bom-strip">
                    <div className="cab-live-bom-item">
                      <span>{lang === "en" ? "ENF 1220×2440" : "ENF 板材"}</span>
                      <b data-testid="live-bom-sheets">{craftBomSummary.totalSheets} {lang === "en" ? "sheets" : "张"}</b>
                    </div>
                    <div className="cab-live-bom-item">
                      <span>{lang === "en" ? "Expanded" : "展开面积"}</span>
                      <b data-testid="live-bom-expanded">{craftBomSummary.expandedAreaM2} m²</b>
                    </div>
                    <div className="cab-live-bom-item">
                      <span>{lang === "en" ? "Craft Add-ons" : "工艺/五金明细"}</span>
                      <b data-testid="live-bom-craft-detail">
                        {[
                          craftBomSummary.drawersQty > 0 ? `${craftBomSummary.drawersQty}抽` : null,
                          craftBomSummary.trouserRacksQty > 0 ? `${craftBomSummary.trouserRacksQty}裤架` : null,
                          craftBomSummary.pushOpenersQty > 0 ? `${craftBomSummary.pushOpenersQty}反弹器` : null,
                          craftBomSummary.golaMeters > 0 ? `Gola ${craftBomSummary.golaMeters}m` : null,
                          craftBomSummary.ledMeters > 0 ? `LED ${craftBomSummary.ledMeters}m` : null,
                          craftBomSummary.aluGlassM2 > 0 ? `玻璃${craftBomSummary.aluGlassM2}㎡` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || (lang === "en" ? "Base hardware" : "标准缓冲五金")}
                      </b>
                    </div>
                    <div className="cab-live-bom-item price">
                      <span>{lang === "en" ? "Foshan Direct" : "佛山拆单直采"}</span>
                      <b data-testid="live-bom-factory-cny">¥{craftBomSummary.factoryDirectCny.toLocaleString("en")}</b>
                    </div>
                  </div>
                </div>
              </div>

              <div className="soft-card cab-controls-card">
                <div className="cab-form-grid">
                  <label className="field">
                    <span>{C.room[lang]}</span>
                    <select
                      value={selected.roomId ?? ""}
                      disabled={locked}
                      onChange={(e) => {
                        const nextRoomId = e.target.value || undefined;
                        const targetRoom = nextRoomId ? fp.rooms.find((r) => r.id === nextRoomId) : undefined;
                        const placed = targetRoom
                          ? placeCabinetOnBestWall(targetRoom, fp, {
                              kind: selected.kind,
                              depthMm: selected.depthMm,
                              maxWidthMm: selected.widthMm,
                              placements: design.placements,
                              existingCabinets: draft.items.filter((c) => c.id !== selected.id),
                            })
                          : null;
                        updateSelected({
                          roomId: nextRoomId,
                          ...(placed
                            ? {
                                widthMm: placed.widthMm,
                                worldPos: placed.worldPos,
                                ...(placed.recommendedDoorStyle ? { doorStyle: placed.recommendedDoorStyle } : {}),
                              }
                            : nextRoomId
                              ? {}
                              : { worldPos: undefined }),
                        });
                      }}
                    >
                      <option value="">{C.unassigned[lang]}</option>
                      {fp.rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name[lang]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{C.kind[lang]}</span>
                    <select
                      value={selected.kind}
                      disabled={locked}
                      onChange={(e) => updateSelected({ kind: e.target.value as CabinetKind })}
                    >
                      {CABINET_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {CABINET_KIND_LABEL[k][lang]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>
                      {C.width[lang]} · <b>{fmtLen(selected.widthMm / 1000, units)}</b>
                    </span>
                    <input
                      type="range"
                      min={600}
                      max={4200}
                      step={50}
                      value={selected.widthMm}
                      disabled={locked}
                      onChange={(e) => updateSelected({ widthMm: Number(e.target.value) })}
                    />
                  </label>
                  <label className="field">
                    <span>
                      {C.height[lang]} · <b>{fmtLen(selected.heightMm / 1000, units)}</b>
                    </span>
                    <input
                      type="range"
                      min={500}
                      max={2700}
                      step={50}
                      value={selected.heightMm}
                      disabled={locked}
                      onChange={(e) => updateSelected({ heightMm: Number(e.target.value) })}
                    />
                  </label>
                  <label className="field">
                    <span>
                      {C.depth[lang]} · <b>{fmtLen(selected.depthMm / 1000, units)}</b>
                    </span>
                    <input
                      type="range"
                      min={280}
                      max={750}
                      step={20}
                      value={selected.depthMm}
                      disabled={locked}
                      onChange={(e) => updateSelected({ depthMm: Number(e.target.value) })}
                    />
                  </label>
                  <label className="field">
                    <span>{C.material[lang]}</span>
                    <select
                      value={selected.material}
                      disabled={locked}
                      onChange={(e) => updateSelected({ material: e.target.value as BoardMaterial })}
                    >
                      {BOARD_MATERIALS.map((m) => (
                        <option key={m} value={m}>
                          {BOARD_MATERIAL_LABEL[m][lang]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{C.doorStyle[lang]}</span>
                    <select
                      value={selected.doorStyle}
                      disabled={locked}
                      onChange={(e) => updateSelected({ doorStyle: e.target.value as DoorStyle })}
                    >
                      {DOOR_STYLES.map((ds) => (
                        <option key={ds} value={ds}>
                          {DOOR_STYLE_LABEL[ds][lang]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{C.hardware[lang]}</span>
                    <select
                      value={selected.hardwareTier}
                      disabled={locked}
                      onChange={(e) => updateSelected({ hardwareTier: e.target.value as HardwareTier })}
                    >
                      {HARDWARE_TIERS.map((ht) => (
                        <option key={ht} value={ht}>
                          {HARDWARE_TIER_LABEL[ht][lang]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Stage 11: Non-standard L-Corner Return, Ceiling-Beam Notch, Interior LED & Auto Door Straightener */}
                <div className="cab-nonstd-box" data-testid="cab-nonstd-controls">
                  <div className="row-between">
                    <b className="tiny">{C.nonStdTitle[lang]}</b>
                    {selected.heightMm - selected.toeKickMm > TALL_DOOR_STRAIGHTENER_THRESHOLD_MM && selected.doorStyle !== "open" && (
                      <span className="chip ok" data-testid="cab-straightener-badge">
                        ✓ {C.straightenerAuto[lang]} (×{selectedDec.hardware.find((h) => h.kind === "door_straightener")?.qty ?? 0})
                      </span>
                    )}
                  </div>
                  <div className="cab-nonstd-row">
                    <label className="reno-checkbox-row">
                      <input
                        type="checkbox"
                        checked={Boolean(selected.cornerWingMm && selected.cornerWingMm >= 600)}
                        disabled={locked}
                        data-testid="cab-lcorner-toggle"
                        onChange={(e) =>
                          updateSelected({
                            cornerWingMm: e.target.checked ? 1000 : undefined,
                            cornerWingSide: e.target.checked ? (selected.cornerWingSide ?? "right") : undefined,
                          })
                        }
                      />
                      <span>{C.cornerWing[lang]}</span>
                    </label>
                    {selected.cornerWingMm && selected.cornerWingMm >= 600 && (
                      <div className="cab-nonstd-inline">
                        <input
                          type="range"
                          min={600}
                          max={2400}
                          step={50}
                          value={selected.cornerWingMm}
                          disabled={locked}
                          aria-label={C.cornerWing[lang]}
                          onChange={(e) => updateSelected({ cornerWingMm: Number(e.target.value) })}
                        />
                        <b className="tiny">{fmtLen(selected.cornerWingMm / 1000, units)}</b>
                        <select
                          value={selected.cornerWingSide ?? "right"}
                          disabled={locked}
                          onChange={(e) => updateSelected({ cornerWingSide: e.target.value as "left" | "right" })}
                        >
                          <option value="right">{C.cornerSideRight[lang]}</option>
                          <option value="left">{C.cornerSideLeft[lang]}</option>
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="cab-nonstd-row">
                    <label className="reno-checkbox-row">
                      <input
                        type="checkbox"
                        checked={Boolean(selected.beamNotchMm)}
                        disabled={locked}
                        data-testid="cab-beam-notch-toggle"
                        onChange={(e) =>
                          updateSelected({
                            beamNotchMm: e.target.checked ? { widthMm: 300, heightMm: 280 } : undefined,
                          })
                        }
                      />
                      <span>{C.beamNotch[lang]}</span>
                    </label>
                    {selected.beamNotchMm && (
                      <div className="cab-nonstd-inline">
                        <label className="tiny">
                          {C.beamNotchW[lang]}
                          <input
                            type="number"
                            min={80}
                            max={800}
                            step={20}
                            value={selected.beamNotchMm.widthMm}
                            disabled={locked}
                            onChange={(e) =>
                              updateSelected({
                                beamNotchMm: { ...selected.beamNotchMm!, widthMm: Number(e.target.value) },
                              })
                            }
                          />
                        </label>
                        <label className="tiny">
                          {C.beamNotchH[lang]}
                          <input
                            type="number"
                            min={80}
                            max={650}
                            step={20}
                            value={selected.beamNotchMm.heightMm}
                            disabled={locked}
                            onChange={(e) =>
                              updateSelected({
                                beamNotchMm: { ...selected.beamNotchMm!, heightMm: Number(e.target.value) },
                              })
                            }
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  <label className="reno-checkbox-row">
                    <input
                      type="checkbox"
                      checked={Boolean(selected.interiorLed)}
                      disabled={locked}
                      data-testid="cab-interior-led-toggle"
                      onChange={(e) => updateSelected({ interiorLed: e.target.checked })}
                    />
                    <span>✨ {C.interiorLed[lang]}</span>
                  </label>

                  {/* Item #161: Bathroom Vanity 3D Wall-Hung Toilet & Wet/Dry Curb Toggles */}
                  {selected.kind === "bath_vanity" && (
                    <div className="cab-bath-opts" data-testid="cab-bath-options">
                      <span className="tiny muted" style={{ fontWeight: 600 }}>{C.bathOptionsTitle[lang]}</span>
                      <label className="reno-checkbox-row">
                        <input
                          type="checkbox"
                          checked={selected.bathOptions?.wallHungToilet !== false}
                          disabled={locked}
                          data-testid="cab-bath-wall-toilet-toggle"
                          onChange={(e) =>
                            updateSelected({
                              bathOptions: { ...(selected.bathOptions ?? {}), wallHungToilet: e.target.checked },
                            })
                          }
                        />
                        <span>🚽 {C.optWallHungToilet[lang]}</span>
                      </label>
                      <label className="reno-checkbox-row">
                        <input
                          type="checkbox"
                          checked={selected.bathOptions?.wetDryShowerCurb !== false}
                          disabled={locked}
                          data-testid="cab-bath-curb-toggle"
                          onChange={(e) =>
                            updateSelected({
                              bathOptions: { ...(selected.bathOptions ?? {}), wetDryShowerCurb: e.target.checked },
                            })
                          }
                        />
                        <span>🚿 {C.optWetDryCurb[lang]}</span>
                      </label>
                      <label className="reno-checkbox-row">
                        <input
                          type="checkbox"
                          checked={selected.bathOptions?.underVanityLed !== false}
                          disabled={locked}
                          onChange={(e) =>
                            updateSelected({
                              bathOptions: { ...(selected.bathOptions ?? {}), underVanityLed: e.target.checked },
                            })
                          }
                        />
                        <span>💡 {C.optUnderLed[lang]}</span>
                      </label>
                      <label className="reno-checkbox-row">
                        <input
                          type="checkbox"
                          checked={selected.bathOptions?.wallDrainCutout !== false}
                          disabled={locked}
                          onChange={(e) =>
                            updateSelected({
                              bathOptions: { ...(selected.bathOptions ?? {}), wallDrainCutout: e.target.checked },
                            })
                          }
                        />
                        <span>🔧 {C.optWallDrain[lang]}</span>
                      </label>
                    </div>
                  )}

                  {/* Item #161: Kitchen Base 3D High-Low Step Toggle */}
                  {selected.kind === "kitchen_base" && (
                    <label className="reno-checkbox-row">
                      <input
                        type="checkbox"
                        checked={Boolean(selected.highLowStepMm && selected.highLowStepMm >= 40)}
                        disabled={locked}
                        data-testid="cab-highlow-toggle"
                        onChange={(e) => updateSelected({ highLowStepMm: e.target.checked ? 90 : 0 })}
                      />
                      <span>📐 {C.optHighLowStep[lang]}</span>
                    </label>
                  )}
                </div>

                <CollapsibleAdvanced title={C.advTitle[lang]}>
                  <div className="cab-form-grid">
                    <label className="field">
                      <span>{C.grain[lang]}</span>
                      <select
                        value={selected.grainDirection}
                        disabled={locked}
                        onChange={(e) => updateSelected({ grainDirection: e.target.value as GrainDirection })}
                      >
                        {GRAIN_DIRECTIONS.map((g) => (
                          <option key={g} value={g}>
                            {GRAIN_DIR_LABEL[g][lang]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>{C.backThick[lang]}</span>
                      <select
                        value={selected.backThicknessMm}
                        disabled={locked}
                        onChange={(e) => updateSelected({ backThicknessMm: Number(e.target.value) })}
                      >
                        <option value={9}>{C.back9[lang]}</option>
                        <option value={5}>{C.back5[lang]}</option>
                      </select>
                    </label>
                  </div>
                </CollapsibleAdvanced>

                {/* Colour swatches */}
                <div className="tiling-subrow">
                  <div className="tiling-swatches">
                    <span className="muted tiny">{C.carcassColor[lang]}</span>
                    {CARCASS_SWATCHES.map((col) => (
                      <button
                        key={col}
                        type="button"
                        className={`tiling-swatch${selected.carcassColor === col ? " on" : ""}`}
                        style={{ background: col }}
                        disabled={locked}
                        aria-label={col}
                        onClick={() => updateSelected({ carcassColor: col })}
                      />
                    ))}
                  </div>
                  <div className="tiling-swatches">
                    <span className="muted tiny">{C.doorColor[lang]}</span>
                    {DOOR_SWATCHES.map((col) => (
                      <button
                        key={col}
                        type="button"
                        className={`tiling-swatch${selected.doorColor === col ? " on" : ""}`}
                        style={{ background: col }}
                        disabled={locked}
                        aria-label={col}
                        onClick={() => updateSelected({ doorColor: col })}
                      />
                    ))}
                  </div>
                </div>

                {/* Building-block zones */}
                <div className="cab-zones">
                  <div className="row-between">
                    <b className="tiny">{C.zonesTitle[lang]}</b>
                    <button
                      type="button"
                      className="btn-pill ghost small"
                      disabled={locked || selected.zones.length >= 6}
                      onClick={addZone}
                    >
                      {C.addZone[lang]}
                    </button>
                  </div>
                  <div className="cab-zone-list">
                    {selected.zones.map((z, idx) => (
                      <div key={z.id} className="cab-zone-row">
                        <span className="cab-zone-num">#{idx + 1}</span>
                        <select
                          value={z.kind}
                          disabled={locked}
                          onChange={(e) => updateZone(z.id, { kind: e.target.value as ZoneKind })}
                        >
                          {ZONE_KINDS.map((zk) => (
                            <option key={zk} value={zk}>
                              {ZONE_KIND_LABEL[zk][lang]}
                            </option>
                          ))}
                        </select>
                        <label className="tiny">
                          {C.shelves[lang]}
                          <input
                            type="number"
                            min={0}
                            max={8}
                            value={z.shelves ?? 2}
                            disabled={locked}
                            onChange={(e) => updateZone(z.id, { shelves: Number(e.target.value) })}
                          />
                        </label>
                        <label className="tiny">
                          {C.drawers[lang]}
                          <input
                            type="number"
                            min={0}
                            max={6}
                            value={z.drawers ?? 0}
                            disabled={locked}
                            onChange={(e) => updateZone(z.id, { drawers: Number(e.target.value) })}
                          />
                        </label>
                        <div className="cab-zone-order-btns">
                          <button
                            type="button"
                            className="icon-btn"
                            disabled={locked || idx === 0}
                            aria-label={C.moveUp[lang]}
                            title={C.moveUp[lang]}
                            onClick={() => moveZone(idx, "up")}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            disabled={locked || idx === selected.zones.length - 1}
                            aria-label={C.moveDown[lang]}
                            title={C.moveDown[lang]}
                            onClick={() => moveZone(idx, "down")}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            disabled={locked || selected.zones.length <= 1}
                            aria-label={C.remove[lang]}
                            onClick={() => removeZone(z.id)}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: TRANSPARENT COST & ANTI-PITFALL */}
          {subTab === "cost" && (
            <div className="cab-cost-stack">
              <div className="cab-compare-grid">
                <div className="soft-card cab-price-card">
                  <span className="muted tiny">{C.projCard[lang]}</span>
                  <b className="cab-price-big">¥{Math.round(bom.cost.projectionQuoteCny).toLocaleString("en")}</b>
                  <small className="muted">
                    {fmtLocal(bom.cost.projectionQuoteCny)} · {fmtArea(bom.cost.projectionAreaM2, units)}
                  </small>
                </div>
                <div className="soft-card cab-price-card warn">
                  <span className="muted tiny">{C.expCard[lang]}</span>
                  <b className="cab-price-big">¥{Math.round(bom.cost.expandedQuoteCny).toLocaleString("en")}</b>
                  <small className="muted">
                    {fmtLocal(bom.cost.expandedQuoteCny)} · {fmtArea(bom.cost.expandedAreaM2, units)} ({C.ratioBadge[lang]}{" "}
                    <b>{bom.cost.expandedRatio}×</b>)
                  </small>
                </div>
                <div className="soft-card cab-price-card best">
                  <span className="muted tiny">{C.factoryCard[lang]}</span>
                  <b className="cab-price-big">¥{Math.round(bom.cost.factoryDirectCny).toLocaleString("en")}</b>
                  <small className="muted">
                    {fmtLocal(bom.cost.factoryDirectCny)} · {bom.totalSheets} {C.kpiSheets[lang]} ({bom.layout.overallUtilizationPct}%)
                  </small>
                </div>
              </div>

              {bom.cost.pitfallAlerts.length > 0 && (
                <div className="soft-card cab-pitfalls">
                  <h4>🛡 {C.pitfallTitle[lang]}</h4>
                  <ul>
                    {bom.cost.pitfallAlerts.map((a, i) => (
                      <li key={i}>{a[lang]}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="soft-card">
                <h4>{C.freightTitle[lang]}</h4>
                <div className="tiling-kpis">
                  <div className="tiling-kpi">
                    <span className="muted tiny">{C.estLanded[lang]}</span>
                    <b>{money(curCode, bom.cost.factoryLandedLocal)}</b>
                  </div>
                  <div className="tiling-kpi">
                    <span className="muted tiny">{C.localRetail[lang]}</span>
                    <b>
                      {money(curCode, bom.cost.localRetailLowLocal)}–{money(curCode, bom.cost.localRetailHighLocal)}
                    </b>
                  </div>
                  <div className="tiling-kpi">
                    <span className="muted tiny">{C.volumeWeight[lang]}</span>
                    <b>
                      {fmtVolume(bom.flatPackCbm, units)} · {bom.flatPackWeightKg} kg
                    </b>
                  </div>
                </div>
                <details className="tiling-explain">
                  <summary>{C.howCalc[lang]}</summary>
                  <ul>
                    {bom.cost.explain.map((e, i) => (
                      <li key={i} className="muted tiny">
                        {e[lang]}
                      </li>
                    ))}
                  </ul>
                </details>
              </div>

              <div className="soft-card">
                <h4>{C.hwTitle[lang]}</h4>
                <table className="cab-table">
                  <thead>
                    <tr>
                      <th>{C.colItem[lang]}</th>
                      <th>{C.colQty[lang]}</th>
                      <th>{C.colUnit[lang]}</th>
                      <th>{C.colSub[lang]}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bom.hardwareSummary.map((h) => (
                      <tr key={`${h.kind}-${h.tier}`}>
                        <td>{h.label[lang]}</td>
                        <td>
                          {h.qty} {h.unit[lang]}
                        </td>
                        <td>¥{h.unitPriceCny}</td>
                        <td>¥{Math.round(h.totalCny).toLocaleString("en")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: 2D CUT-SHEET PREVIEW & FACTORY EXPORTS */}
          {subTab === "cutlist" && (
            <div className="cab-cutlist-stack">
              <div className="soft-card">
                <div className="cab-actions">
                  <label className="inline-field">
                    <span>{C.boardFormat[lang]}</span>
                    <select
                      value={draft.boardFormatId ?? "std_1220x2440"}
                      disabled={locked}
                      onChange={(e) => {
                        setDraft((prev) => ({ ...prev, boardFormatId: e.target.value }));
                        setActiveSheetIdx(0);
                        setSaveState("idle");
                      }}
                    >
                      {BOARD_FORMATS.map((bf) => (
                        <option key={bf.id} value={bf.id}>
                          {bf.label[lang]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="btn-pill primary small"
                    disabled={!isGuest && locked}
                    onClick={() => {
                      if (isGuest) {
                        openAuthModal({
                          actionLabel: C.downloadDxf[lang],
                          reason: "请先登录后再导出定制柜 CNC 拆单 DXF 图纸。",
                        });
                        return;
                      }
                      if (locked) return;
                      triggerDownload(
                        `kanshan-cabinets-cutlist-${design.id}.dxf`,
                        exportCutlistToDxf(bom.layout, { title: `Kanshan Cabinet Cutlist (${bom.totalSheets} sheets)` }),
                        "application/dxf",
                      );
                    }}
                  >
                    ⬇ {C.downloadDxf[lang]}
                  </button>
                  <button
                    type="button"
                    className="btn-pill ghost small"
                    disabled={!isGuest && locked}
                    onClick={() => {
                      if (isGuest) {
                        openAuthModal({
                          actionLabel: C.downloadCsv[lang],
                          reason: "请先登录后再导出定制柜 BOM 清单 CSV。",
                        });
                        return;
                      }
                      if (locked) return;
                      triggerDownload(
                        `kanshan-cabinets-bom-${design.id}.csv`,
                        exportCabinetBomToCsv(bom, lang, {
                          levels: design.levels,
                          floorplan: fp,
                          mepPoints,
                        }),
                        "text/csv;charset=utf-8",
                      );
                    }}
                  >
                    ⬇ {C.downloadCsv[lang]}
                  </button>
                  <button
                    type="button"
                    className="btn-pill ghost small"
                    disabled={!isGuest && locked}
                    onClick={() => {
                      if (isGuest) {
                        openAuthModal({
                          actionLabel: C.downloadGltf[lang],
                          reason: "请先登录后再导出定制柜 3D GLTF 模型。",
                        });
                        return;
                      }
                      if (locked) return;
                      triggerDownload(
                        `kanshan-cabinets-${design.id}.gltf`,
                        JSON.stringify(exportCabinetsToGltf(bom.decompositions), null, 2),
                        "model/gltf+json",
                      );
                    }}
                  >
                    ⬇ {C.downloadGltf[lang]}
                  </button>
                </div>

                <div className="tiling-kpis" style={{ marginTop: 10 }}>
                  <div className="tiling-kpi">
                    <span className="muted tiny">{C.kpiSheets[lang]}</span>
                    <b>{bom.totalSheets}</b>
                  </div>
                  <div className="tiling-kpi">
                    <span className="muted tiny">{C.kpiUtil[lang]}</span>
                    <b>{bom.layout.overallUtilizationPct}%</b>
                  </div>
                  <div className="tiling-kpi">
                    <span className="muted tiny">{C.kpiOffcuts[lang]}</span>
                    <b>
                      {bom.layout.reusableOffcutCount} ({bom.layout.reusableOffcutAreaM2} m²)
                    </b>
                  </div>
                  <div className="tiling-kpi">
                    <span className="muted tiny">{C.kpiEdge[lang]}</span>
                    <b>{bom.totalEdgeBandingM} m</b>
                  </div>
                </div>
                <p className="muted tiny" style={{ marginTop: 8 }}>
                  {bom.layout.explain[lang]}
                </p>
              </div>

              {bom.layout.sheets.length > 0 && activeSheet && (
                <div className="soft-card">
                  <div className="cab-pills" style={{ marginBottom: 10 }}>
                    {bom.layout.sheets.map((sh, idx) => (
                      <button
                        key={sh.sheetIndex}
                        type="button"
                        className={`scope-chip${idx === activeSheetIdx ? " active" : ""}`}
                        onClick={() => setActiveSheetIdx(idx)}
                      >
                        #{sh.sheetIndex} · {C.sheetGroup[sh.materialGroup][lang]} {sh.thicknessMm}mm · {sh.utilizationPct}%
                      </button>
                    ))}
                  </div>
                  <div className="cab-sheet-legend muted tiny">
                    <span>
                      <i style={{ background: "#ecd9bf" }} />
                      {C.legendPart[lang]}
                    </span>
                    <span>
                      <i style={{ background: "var(--ok-bg)", border: "1px dashed var(--ok)" }} />
                      {C.legendOffcut[lang]}
                    </span>
                    <span>{C.legendGrain[lang]}</span>
                  </div>
                  <CutSheetSvg sheet={activeSheet} />
                </div>
              )}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
