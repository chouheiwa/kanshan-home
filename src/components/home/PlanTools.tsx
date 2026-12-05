"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { DEFAULT_FINISHES, FLOORS, WALLPAPERS } from "@/lib/home/finishes";
import { roomInterior, wallSegments } from "@/lib/home/geometry";
import { distanceToEdge, ROOM_KINDS, validateImportedPlan } from "@/lib/home/importPlan";
import { pointInPolygon } from "@/lib/home/layout";
import { computeDimensionChains, computeQuantities } from "@/lib/home/plan2d/dimensions";
import {
  addWallOpening,
  computeWallMitres,
  fromFloorplan,
  nodeMapOf,
  openingWorldEndpoints,
  removeWallOpening,
  setWallLength,
  setWallThickness,
  toFloorplan,
  wallEndpoints,
  type Plan2DModel,
} from "@/lib/home/plan2d/walls";
import {
  FLOORPLAN_UPLOAD_ACCEPT,
  detectFloorplanFormat,
  isRasterPlanFormat,
  type RasterPlanFormat,
} from "@/lib/home/imageFormats";
import { prepareRasterPlanUpload, rasterFileToTakeoff } from "@/lib/home/clientImage";
import { captureRoomAtPoint, type GrayscaleRaster } from "@/lib/home/takeoff/oneclick";
import { openPdfInBrowser, type BrowserPdfHandle, type RenderedPdfPage } from "@/lib/home/takeoff/pdfIngest";
import {
  appendDimensionCheck,
  calibrateFromPageWidth,
  calibrateFromRatio,
  calibrateFromTwoPoints,
  createProvenance,
  pixelToWorld,
  verifyDimensionCheck,
  type PxPoint,
  type ScaleCalibration,
  type ScaleProvenance,
} from "@/lib/home/takeoff/scale";
import { CLASS_COLOUR } from "@/lib/home/electric/labels";
import { electricalPlan } from "@/lib/home/electric/plan";
import { heatingPlan } from "@/lib/home/heating";
import type { LevelsSettings } from "@/lib/home/levels/types";
import { detectMepCrossings } from "@/lib/home/mep/crossings";
import { PLUMB_COLOUR } from "@/lib/home/plumbing/labels";
import { plumbingPlan } from "@/lib/home/plumbing/plan";
import { utilityRoutes } from "@/lib/home/utilities";
import {
  UTILITY_KINDS,
  type CatalogItem,
  type Design,
  type ElectricSettings,
  type Finishes,
  type Floorplan,
  type ImportedFloorplan,
  type Lang,
  type Placement,
  type Pt,
  type Room,
  type Units,
  type UtilityPoint,
} from "@/lib/home/types";
import { bigInputOf, bigUnit, fmtArea, fmtLen, fmtRoomLen, metresFromBig } from "@/lib/home/units";
import { useAuth } from "@/components/auth/AuthProvider";
import { ExportPlanButtons } from "./ExportActions";

const copy = {
  upload: ["Import floor plan", "匯入戶型圖", "間取り図を取り込む", "导入户型图"],
  file: [
    "Drawing (JPG, JPEG, PNG, WebP, PDF, DXF, DWG · PDF up to 15 MB)",
    "圖紙（JPG、JPEG、PNG、WebP、PDF、DXF、DWG；PDF 最多 15 MB）",
    "図面（JPG・JPEG・PNG・WebP・PDF・DXF・DWG、PDFは最大15 MB）",
    "图纸（JPG、JPEG、PNG、WebP、PDF、DXF、DWG；PDF 最多 15 MB）",
  ],
  width: ["Actual plan width (m)", "圖上戶型嘅實際闊度（米）", "間取り全体の実際の幅（m）", "户型的实际宽度（米）"],
  widthFt: ["Actual plan width (ft)", "圖上戶型嘅實際闊度（呎）", "間取り全体の実際の幅（ft）", "户型的实际宽度（英尺）"],
  scale: [
    "JPG / JPEG / PNG / WebP images support auto-recognition or one-click room capture (oversized photos are auto-compressed). PDF opens a page picker; CAD uses drawing units.",
    "JPG / JPEG / PNG / WebP 圖片支援自動識別同一鍵識房（大圖會自動等比壓縮）。PDF 支援選頁，CAD 用圖紙單位。",
    "JPG・JPEG・PNG・WebP画像は自動認識・ワンクリック部屋取得に対応（高解像度画像は自動圧縮）。PDFはページ選択、CADは図面単位を使用します。",
    "JPG / JPEG / PNG / WebP 图片支持自动识别与一键识房（大图会自动等比压缩）。PDF 支持选页，CAD 使用图纸单位。",
  ],
  vision: [
    "If a vision model is configured, the image (JPG / PNG / WebP) is sent to that service for recognition.",
    "如果已設定視覺模型，圖片（JPG / PNG / WebP）會交俾該服務識別。",
    "画像認識モデルが設定されている場合、画像（JPG / PNG / WebP）はそのサービスに送信されます。",
    "如果已配置视觉模型，图片（JPG / PNG / WebP）会发送给该服务识别。",
  ],
  unsupportedFile: [
    "Unsupported file format. Please choose a JPG, JPEG, PNG, WebP, PDF, DXF, or DWG file.",
    "不支援該檔案格式，請選擇 JPG、JPEG、PNG、WebP、PDF、DXF 或 DWG 檔案。",
    "未対応のファイル形式です。JPG・JPEG・PNG・WebP・PDF・DXF・DWG を選択してください。",
    "不支持该文件格式，请选择 JPG、JPEG、PNG、WebP、PDF、DXF 或 DWG 文件。",
  ],
  dropOrChoose: [
    "Drag & drop a JPG / PNG / WebP / PDF / DXF file here, or choose one below.",
    "可將 JPG / PNG / WebP / PDF / DXF 拖到此處，或在下方選擇檔案。",
    "JPG・PNG・WebP・PDF・DXF をここにドロップするか、下から選択してください。",
    "支持将 JPG / PNG / WebP / PDF / DXF 拖到此处，或在下方选择文件。",
  ],
  recognize: ["Recognize drawing", "識別圖紙", "図面を認識", "识别图纸"],
  recognizing: ["Recognizing…", "識別緊…", "認識中…", "正在识别…"],
  openInteractive: ["Open one-click capture", "開啟單擊識房", "ワンクリック取得を開く", "打开一键识房"],
  loadingPdf: ["Loading PDF pages…", "載入 PDF 頁面緊…", "PDFページを読み込み中…", "正在加载 PDF 页面…"],
  pickPage: ["Select a floor plan page (%s pages)", "揀選戶型圖頁面（共 %s 頁）", "間取りページを選択（全%sページ）", "选择户型图页面（共 %s 页）"],
  pageNum: ["Page %s", "第 %s 頁", "ページ %s", "第 %s 页"],
  detectedScale: ["Detected %s", "偵測到 %s", "検出 %s", "检测到 %s"],
  applyDetectedScale: ["Use %s scale", "套用 %s 比例", "%s の縮尺を使う", "套用 %s 比例"],
  stepCalibrate: ["1. Calibrate scale", "1. 校準比例尺", "1. 縮尺を校正", "1. 校准比例尺"],
  stepCheck: ["2. Check dimension", "2. 覆核尺寸", "2. 寸法を確認", "2. 复核尺寸"],
  stepCapture: ["3. Click rooms", "3. 單擊識房", "3. 部屋をクリック", "3. 单击识房"],
  calibrateHint: ["Click two points along a known wall or dimension bar, enter its real length, and apply.", "喺圖上已知長度嘅牆或者尺寸線兩端各點一下，輸入實際長度後套用。", "既知の壁や寸法線の両端を2点クリックし、実寸を入力して適用します。", "在图上已知长度的墙或尺寸线两端各点一下，输入实际长度后套用。"],
  checkHint: ["Optional: click two points on another wall to verify accuracy and catch 2× scale errors.", "可選：再點另一段已知牆長，即時核對誤差百分比，防止比例尺翻倍出錯。", "任意：別の壁の2点をクリックして誤差率を確認し、2倍ズレなどの縮尺ミスを防ぎます。", "可选：再点另一段已知墙长，实时核对误差百分比，防止比例尺翻倍出错。"],
  captureHint: ["Pick a room type, then click inside any room — hatch lines and tile grids are filtered out automatically.", "揀好房間類型後直接點入房間內部，系統會自動過濾瓷磚網格同陰影斜線。", "部屋タイプを選んで部屋の内側をクリック。タイル目地やハッチ線を自動で除外します。", "选好房间类型后直接点击房间内部，系统会自动过滤瓷砖网格和阴影斜线。"],
  knownLength: ["Known length (%s)", "已知實際長度（%s）", "実際の長さ（%s）", "已知实际长度（%s）"],
  applyScale: ["Apply scale", "套用比例尺", "縮尺を適用", "套用比例尺"],
  verifyScale: ["Check accuracy", "核對誤差", "精度を確認", "核对误差"],
  clearPoints: ["Reset points", "重設點位", "点をリセット", "重置点位"],
  scaleReady: ["Scale ready · %s px/m", "比例尺已就緒 · %s px/m", "縮尺設定済み・%s px/m", "比例尺已就绪 · %s px/m"],
  checkPass: ["Verified ✓ (%s% error)", "已核驗 ✓（誤差 %s%）", "確認済み ✓（誤差 %s%）", "已核验 ✓（误差 %s%）"],
  checkWarn: ["Close (%s% error — double-check)", "接近（誤差 %s%，建議覆核）", "近似（誤差 %s%・要再確認）", "接近（误差 %s%，建议复核）"],
  checkFail: ["Mismatch (%s% error — recalibrate)", "偏差較大（誤差 %s%，請重校）", "誤差大（%s%・再校正を推奨）", "偏差较大（误差 %s%，请重校）"],
  roomKindLabel: ["Room type", "房間類型", "部屋の種類", "房间类型"],
  capturedCount: ["Captured rooms (%s)", "已擷取房間（%s 間）", "取得済みの部屋（%s室）", "已捕获房间（%s 间）"],
  removeRoom: ["Remove", "移除", "削除", "移除"],
  autoRecognizePage: ["Auto-recognize page", "自動識別整頁", "ページを自動認識", "自动识别整页"],
  proceedReview: ["Review rooms →", "核對並編輯 →", "確認・編集へ →", "核对并编辑 →"],
  captureFailed: ["Could not enclose that room (wall gap or outside boundary). Try clicking near the room center.", "未能閉合該房間（可能喺牆外或有大缺口），請嘗試點房間中央。", "部屋を閉じられませんでした（壁の外側または大きな開口）。部屋の中央付近をクリックしてください。", "未能闭合该房间（可能在墙外或有大缺口），请尝试点击房间中央。"],
  review: ["Review recognized rooms", "核對識別結果", "認識結果を確認", "核对识别结果"],
  retry: ["Choose another drawing", "重新選擇圖紙", "図面を選び直す", "重新选择图纸"],
  original: ["Original drawing", "原始戶型圖", "元の図面", "原始户型图"],
  clues: ["Wall clues: %s by label · %s by thickness", "牆體線索：圖上標註 %s 段 · 粗牆 %s 段", "壁の手がかり：図面表記 %s 件・厚み %s 件", "墙体线索：图上标注 %s 段 · 粗墙 %s 段"],
  clueLabel: ["Structural label on drawing", "圖紙有結構標註", "図面に構造の表記あり", "图纸有结构标注"],
  clueThickness: ["Unusually thick wall", "較厚嘅牆體", "厚みのある壁", "较厚的墙体"],
  pointType: ["Point type", "點位類型", "設備の種類", "点位类型"],
  door: ["Edit doors", "修正門位", "ドア位置を修正", "修正门位"],
  doors: ["Click a wall to add a door. Click a door to remove it.", "點牆加入門位，再點門位可以刪除。", "壁をクリックしてドアを追加し、ドアをクリックして削除します。", "点击墙体添加门，再次点击门可以删除。"],
  showDims: ["Show dimensions", "顯示尺寸標註", "寸法を表示", "显示尺寸标注"],
  edit2d: ["2D wall & dimension editor", "2D 牆體與尺寸編輯", "2D壁・寸法エディタ", "2D 墙体与尺寸编辑"],
  edit2dHint: ["Click any wall to adjust its exact length, thickness, or add doors & windows.", "點選任意牆體即可修改精準長度、牆厚，或者加門開窗。", "壁をクリックすると正確な長さ・厚みの変更やドア・窓の追加ができます。", "点击任意墙体即可修改精准长度、墙厚，或者加门开窗。"],
  wallSelected: ["Selected wall", "已選牆體", "選択中の壁", "已选墙体"],
  wallLen: ["Wall length (%s)", "牆長（%s）", "壁の長さ（%s）", "墙长（%s）"],
  wallThick: ["Thickness", "牆厚", "壁厚", "墙厚"],
  applyLen: ["Update length", "更新長度", "長さを更新", "更新长度"],
  addDoor: ["+ Add door", "+ 加門洞", "+ ドア追加", "+ 加门洞"],
  addWindow: ["+ Add window", "+ 加窗戶", "+ 窓を追加", "+ 加窗户"],
  removeOpening: ["Remove opening", "移除門窗", "開口を削除", "移除门窗"],
  exportDxf: ["Export DXF", "匯出 DXF", "DXF出力", "导出 DXF"],
  exportPdf: ["Export Annotated PDF", "匯出標註 PDF", "寸法入りPDF", "导出标注 PDF"],
  totalsLine: ["Total area %s · Perimeter %s · %s walls", "總面積 %s · 總周長 %s · %s 段牆體", "合計面積 %s・周長 %s・壁%s本", "总面积 %s · 总周长 %s · %s 段墙体"],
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
  ufh_manifold: ["UFH manifold", "地暖分集水器", "床暖房ヘッダー", "地暖分集水器"],
  mepLayerToggle: ["Show 2D orthogonal MEP routes", "顯示 2D 正交水電走線", "2D直交設備配管を表示", "显示 2D 正交水电走线"],
  inferredOriginNote: ["Auto-inferred origins active — click on plan to calibrate", "已智能推斷起點，點擊平面可校準", "起点を自動推定済み・クリックで位置調整", "已智能推断起点，可点击平面校准"],
  mepPower: ["Power", "強電", "強電", "强电"],
  mepData: ["Weak/LAN", "弱電", "弱電", "弱电"],
  mepCold: ["Cold", "冷水", "給水", "冷水"],
  mepHot: ["Hot", "熱水", "給湯", "热水"],
  mepDrain: ["Drain", "排水", "排水", "排水"],
  mepHeating: ["UFH", "地暖", "床暖", "地暖"],
  crossingBadge: ["Bridge + 300mm foil", "過橋彎+300mm錫紙", "ブリッジ+300mm箔", "过桥弯+300mm锡箔"],
  riserBadge: ["Vertical riser", "層間立管", "縦立管", "层间立管"],
  power: ["Outlet", "插座", "コンセント", "插座"],
  water: ["Water fixture", "用水設備", "給水器具", "用水设备"],
  drain: ["Drain point", "排水點", "排水口", "排水点"],
  living: ["Living room", "客飯廳", "リビング", "客饭厅"],
  dining: ["Dining room", "餐廳", "ダイニング", "餐厅"],
  bedroom: ["Bedroom", "睡房", "寝室", "卧室"],
  washitsu: ["Washitsu (Tatami)", "和室榻榻米", "和室（畳）", "和室"],
  study: ["Study", "書房", "書斎", "书房"],
  kitchen: ["Kitchen", "廚房", "キッチン", "厨房"],
  bathroom: ["Bathroom", "浴室", "浴室", "浴室"],
  laundry: ["Laundry / Utility", "家政洗衣房", "ランドリー", "洗衣房"],
  genkan: ["Genkan Entry", "玄關落塵區", "玄関土間", "玄关"],
  balcony: ["Balcony", "露台", "バルコニー", "阳台"],
  terrace: ["Terrace", "屋頂露台", "ルーフテラス", "露台"],
  courtyard: ["Courtyard", "庭院", "中庭・庭", "庭院"],
  basement: ["Basement", "地庫", "地下室", "地下室"],
  garage: ["Garage", "車庫", "ガレージ", "车库"],
  stairwell: ["Stairwell", "樓梯間", "階段室", "楼梯间"],
  void: ["Atrium Void", "挑空中庭", "吹き抜け", "挑空"],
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

export type Drawing = Floorplan & Partial<Pick<ImportedFloorplan, "wallClues" | "scaleProvenance">>;
type DiagramRoutes = ReturnType<typeof utilityRoutes>;
const colours: Record<UtilityPoint["kind"], string> = {
  panel: "#955315", power: "#955315",
  supply: "#205baa", water: "#205baa",
  stack: "#137564", drain: "#137564",
  network: "#7c3aed",
  ac_outdoor: "#0f766e",
  ufh_manifold: "#ea580c",
};

/** children：叠加在户型上的 SVG（坐标 = 户型米制坐标，y 轴即 z） */
export function PlanDiagram({
  fp,
  lang,
  points = [],
  routes = [],
  onPick,
  showDimensions = false,
  units = "metric",
  children,
}: {
  fp: Drawing;
  lang: Lang;
  points?: UtilityPoint[];
  routes?: DiagramRoutes;
  onPick?: (p: Pt) => void;
  showDimensions?: boolean;
  units?: Units;
  children?: ReactNode;
}) {
  const { minX, minZ, maxX, maxZ } = fp.bounds;
  const span = Math.max(maxX - minX, maxZ - minZ, 1);
  const inset = showDimensions ? Math.max(1.35, span * 0.14) : span * 0.06;
  const walls = useMemo(() => wallSegments(fp), [fp]);
  const dims = useMemo(() => (showDimensions ? computeDimensionChains(fp, { units }) : []), [fp, showDimensions, units]);
  const t = translate(lang);

  function pick(event: MouseEvent<SVGSVGElement>) {
    if (!onPick) return;
    const svg = event.currentTarget;
    const transform = svg.getScreenCTM();
    if (!transform) return;
    const location = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
    onPick({ x: Math.round(location.x * 1000) / 1000, z: Math.round(location.y * 1000) / 1000 });
  }

  const fontSize = Math.min(0.27, span / 45);
  const dimFont = Math.min(0.22, span / 55);

  return (
    <svg className={`plan-diagram${onPick ? " plan-diagram-pick" : ""}`} viewBox={`${minX - inset} ${minZ - inset} ${maxX - minX + inset * 2} ${maxZ - minZ + inset * 2}`} onClick={onPick ? pick : undefined} role="img" aria-label={t("review")}>
      {fp.rooms.map((room) => {
        const c = roomInterior(room.polygon);
        return (
          <g key={room.id}>
            <polygon fill="#fbf7ef" points={room.polygon.map((p) => `${p.x},${p.z}`).join(" ")} />
            <text x={c.x} y={c.z} textAnchor="middle" fontSize={fontSize} fill="#5e594f">{room.name[lang]}</text>
            {showDimensions && (
              <text x={c.x} y={c.z + fontSize * 1.15} textAnchor="middle" fontSize={fontSize * 0.78} fill="#8c8578">
                {fmtArea(room.area, units)}
              </text>
            )}
          </g>
        );
      })}
      {walls.map(({ a, b }, i) => <line key={i} x1={a.x} y1={a.z} x2={b.x} y2={b.z} stroke="#3f463b" strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinecap="round" />)}
      {fp.doors.map((d) => <circle key={d.id} cx={d.x} cy={d.z} r={span * 0.013} fill="#7a8d6d"><title>{t("door")}</title></circle>)}
      {fp.wallClues?.map(({ a, b, reason }, i) => <line key={i} x1={a.x} y1={a.z} x2={b.x} y2={b.z} stroke="#d57527" strokeWidth={4} strokeDasharray={reason === "thick" ? "5 4" : undefined} vectorEffect="non-scaling-stroke"><title>{t(reason === "label" ? "clueLabel" : "clueThickness")}</title></line>)}
      {dims.map((dim) => {
        const mx = (dim.offsetA.x + dim.offsetB.x) / 2;
        const mz = (dim.offsetA.z + dim.offsetB.z) / 2;
        const isInt = dim.kind === "interior";
        return (
          <g key={dim.id} className="plan-dim-chain">
            {!isInt && (
              <>
                <line x1={dim.a.x} y1={dim.a.z} x2={dim.offsetA.x} y2={dim.offsetA.z} stroke="#b6afa2" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                <line x1={dim.b.x} y1={dim.b.z} x2={dim.offsetB.x} y2={dim.offsetB.z} stroke="#b6afa2" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              </>
            )}
            <line
              x1={dim.offsetA.x}
              y1={dim.offsetA.z}
              x2={dim.offsetB.x}
              y2={dim.offsetB.z}
              stroke={isInt ? "#7a8d6d" : "#4b5548"}
              strokeWidth={isInt ? 1 : 1.3}
              strokeDasharray={isInt ? "3 2" : undefined}
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={dim.orientation === "vertical" ? mx - dimFont * 0.55 : mx}
              y={dim.orientation === "vertical" ? mz : mz - dimFont * 0.35}
              textAnchor="middle"
              fontSize={dimFont}
              fill={isInt ? "#556a49" : "#3f463b"}
              transform={dim.orientation === "vertical" ? `rotate(-90 ${mx - dimFont * 0.55} ${mz})` : undefined}
            >
              {dim.label}
            </text>
          </g>
        );
      })}
      {routes.flatMap(({ path, point }, i) => path ? <polyline key={i} points={path.map((p) => `${p.x},${p.z}`).join(" ")} fill="none" stroke={colours[point.kind]} strokeWidth={2} strokeDasharray={point.kind === "drain" ? "3 4" : "6 3"} vectorEffect="non-scaling-stroke" /> : [])}
      {points.map((p, i) => <circle key={i} cx={p.x} cy={p.z} r={span * 0.017} fill={colours[p.kind]} stroke="#fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke"><title>{t(p.kind)}</title></circle>)}
      {children}
    </svg>
  );
}

/**
 * Clean 2D wall-graph & dimension editor (thick mitred walls, click-to-resize wall length,
 * wall thickness, door/window host placement, and live quantities).
 */
export function Plan2DEditor({
  fp,
  lang,
  units = "metric",
  onChange,
  readOnly = false,
}: {
  fp: Drawing;
  lang: Lang;
  units?: Units;
  onChange?: (next: Floorplan, model: Plan2DModel) => void;
  readOnly?: boolean;
}) {
  const t = translate(lang);
  const [model, setModel] = useState<Plan2DModel>(() => fromFloorplan(fp, { includeInferredWindows: readOnly }));
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [lenDraft, setLenDraft] = useState("");

  useEffect(() => {
    setModel(fromFloorplan(fp, { includeInferredWindows: readOnly }));
  }, [fp, readOnly]);

  const mitres = useMemo(() => computeWallMitres(model), [model]);
  const dims = useMemo(() => computeDimensionChains(model, { units }), [model, units]);
  const qty = useMemo(() => computeQuantities(model), [model]);
  const nodes = useMemo(() => nodeMapOf(model), [model]);
  const projected = useMemo(() => toFloorplan(model), [model]);

  const selectedWall = model.walls.find((w) => w.id === selectedWallId) ?? null;
  const selectedGeom = selectedWall ? wallEndpoints(selectedWall, nodes) : null;
  const selectedOpenings = selectedWall ? model.openings.filter((o) => o.wallId === selectedWall.id) : [];

  const { minX, minZ, maxX, maxZ } = projected.bounds;
  const span = Math.max(maxX - minX, maxZ - minZ, 1);
  const inset = Math.max(1.35, span * 0.14);
  const fontSize = Math.min(0.25, span / 46);
  const dimFont = Math.min(0.21, span / 56);

  function commit(next: Plan2DModel) {
    setModel(next);
    if (onChange) onChange(toFloorplan(next), next);
  }

  function selectWall(wallId: string) {
    setSelectedWallId(wallId);
    const w = model.walls.find((x) => x.id === wallId);
    const g = w ? wallEndpoints(w, nodes) : null;
    if (g) setLenDraft(String(Math.round(bigInputOf(g.length, units) * 100) / 100));
  }

  return (
    <div className="plan2d-editor">
      <p className="muted">{t("edit2dHint")}</p>
      <svg
        className="plan-diagram plan-diagram-pick"
        viewBox={`${minX - inset} ${minZ - inset} ${maxX - minX + inset * 2} ${maxZ - minZ + inset * 2}`}
        role="img"
        aria-label={t("edit2d")}
      >
        {model.rooms.map((room) => {
          const c = roomInterior(room.polygon);
          return (
            <g key={room.id}>
              <polygon fill="#fbf7ef" points={room.polygon.map((p) => `${p.x},${p.z}`).join(" ")} />
              <text x={c.x} y={c.z} textAnchor="middle" fontSize={fontSize} fill="#5e594f">{room.name[lang]}</text>
              <text x={c.x} y={c.z + fontSize * 1.15} textAnchor="middle" fontSize={fontSize * 0.78} fill="#8c8578">
                {fmtArea(room.area, units)}
              </text>
            </g>
          );
        })}
        {mitres.map((m) => {
          const wall = model.walls.find((w) => w.id === m.wallId);
          const isSel = m.wallId === selectedWallId;
          const fill = isSel ? "#2a6f52" : wall?.role === "structural" ? "#d57527" : "#3f463b";
          return (
            <polygon
              key={m.wallId}
              points={m.outline.map((p) => `${p.x},${p.z}`).join(" ")}
              fill={fill}
              stroke={isSel ? "#174230" : "#242822"}
              strokeWidth={isSel ? 2 : 0.8}
              vectorEffect="non-scaling-stroke"
              style={{ cursor: "pointer" }}
              onClick={() => selectWall(m.wallId)}
            />
          );
        })}
        {model.openings.map((op) => {
          const g = openingWorldEndpoints(op, model);
          if (!g) return null;
          if (op.kind === "door") {
            return (
              <g key={op.id}>
                <line x1={g.a.x} y1={g.a.z} x2={g.b.x} y2={g.b.z} stroke="#fbf7ef" strokeWidth={5} vectorEffect="non-scaling-stroke" />
                <circle cx={g.center.x} cy={g.center.z} r={span * 0.013} fill="#2a6f52" />
              </g>
            );
          }
          return (
            <line key={op.id} x1={g.a.x} y1={g.a.z} x2={g.b.x} y2={g.b.z} stroke="#3885ba" strokeWidth={4} vectorEffect="non-scaling-stroke" />
          );
        })}
        {dims.map((dim) => {
          const mx = (dim.offsetA.x + dim.offsetB.x) / 2;
          const mz = (dim.offsetA.z + dim.offsetB.z) / 2;
          const isInt = dim.kind === "interior";
          return (
            <g key={dim.id} pointerEvents="none">
              <line
                x1={dim.offsetA.x}
                y1={dim.offsetA.z}
                x2={dim.offsetB.x}
                y2={dim.offsetB.z}
                stroke={isInt ? "#7a8d6d" : "#4b5548"}
                strokeWidth={isInt ? 1 : 1.3}
                strokeDasharray={isInt ? "3 2" : undefined}
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={dim.orientation === "vertical" ? mx - dimFont * 0.55 : mx}
                y={dim.orientation === "vertical" ? mz : mz - dimFont * 0.35}
                textAnchor="middle"
                fontSize={dimFont}
                fill={isInt ? "#556a49" : "#3f463b"}
                transform={dim.orientation === "vertical" ? `rotate(-90 ${mx - dimFont * 0.55} ${mz})` : undefined}
              >
                {dim.label}
              </text>
            </g>
          );
        })}
      </svg>

      <p className="muted small">
        {t("totalsLine")
          .replace("%s", fmtArea(qty.totalAreaM2, units))
          .replace("%s", fmtRoomLen(qty.totalPerimeterM, units))
          .replace("%s", String(model.walls.length))}
      </p>

      {selectedWall && selectedGeom && !readOnly && (
        <div className="plan2d-wall-bar">
          <strong>{t("wallSelected")} ({fmtRoomLen(selectedGeom.length, units)} · {fmtLen(selectedWall.thickness, units)})</strong>
          <div className="plan-toolbar">
            <label className="plan2d-inline">
              <span>{t("wallLen").replace("%s", bigUnit(units))}</span>
              <input
                type="number"
                step="any"
                min={0.3}
                max={units === "imperial" ? 130 : 40}
                value={lenDraft}
                onChange={(e) => setLenDraft(e.target.value)}
                style={{ width: 88 }}
              />
            </label>
            <button
              type="button"
              className="btn small-btn primary"
              onClick={() => {
                const v = Number(lenDraft);
                if (!Number.isFinite(v) || v <= 0) return;
                const metres = units === "imperial" ? metresFromBig(v, "imperial") : v;
                if (metres < 0.3 || metres > 40) return;
                commit(setWallLength(model, selectedWall.id, metres));
              }}
            >
              {t("applyLen")}
            </button>
            <label className="plan2d-inline">
              <span>{t("wallThick")}</span>
              <select
                value={selectedWall.thickness}
                onChange={(e) => commit(setWallThickness(model, selectedWall.id, Number(e.target.value)))}
              >
                {[0.12, 0.2, 0.24].map((th) => (
                  <option key={th} value={th}>{fmtLen(th, units)}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn small-btn"
              onClick={() => commit(addWallOpening(model, selectedWall.id, "door", selectedGeom.length / 2))}
            >
              {t("addDoor")}
            </button>
            <button
              type="button"
              className="btn small-btn"
              onClick={() => commit(addWallOpening(model, selectedWall.id, "window", selectedGeom.length / 2))}
            >
              {t("addWindow")}
            </button>
            {selectedOpenings.map((op) => (
              <button
                key={op.id}
                type="button"
                className="btn small-btn"
                onClick={() => commit(removeWallOpening(model, op.id))}
              >
                {t("removeOpening")} ({op.kind})
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

type CapturedRoomDraft = {
  id: string;
  kind: Room["kind"];
  pixelPolygon: PxPoint[];
  areaM2: number;
};

export function FloorplanImport({
  lang,
  onClose,
  onSave,
  units = "metric",
  initialFile = null,
}: {
  lang: Lang;
  onClose: () => void;
  onSave: (plan: ImportedFloorplan) => Promise<boolean>;
  units?: Units;
  initialFile?: File | null;
}) {
  const t = translate(lang);
  const [plan, setPlan] = useState<ImportedFloorplan | null>(null);
  const [fileName, setFileName] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState("");
  const [sourceImage, setSourceImage] = useState("");
  const [dragOver, setDragOver] = useState(false);
  useEffect(() => () => { if (sourceImage && sourceImage.startsWith("blob:")) URL.revokeObjectURL(sourceImage); }, [sourceImage]);
  useEffect(() => () => { if (selectedPreviewUrl && selectedPreviewUrl.startsWith("blob:")) URL.revokeObjectURL(selectedPreviewUrl); }, [selectedPreviewUrl]);

  const [busy, setBusy] = useState(false);
  const { handleAuthRequired } = useAuth();
  const [confirmed, setConfirmed] = useState(false);
  const [editDoors, setEditDoors] = useState(false);
  const [showDims, setShowDims] = useState(true);
  const [edit2dMode, setEdit2dMode] = useState(false);
  const [error, setError] = useState("");

  // PDF multi-page + interactive takeoff state
  const pdfHandleRef = useRef<BrowserPdfHandle | null>(null);
  const [pdfThumbs, setPdfThumbs] = useState<Array<{ pageNumber: number; url: string; scaleLabel?: string }>>([]);
  const [activeSheet, setActiveSheet] = useState<(RenderedPdfPage & { sourceFormat: "pdf" | RasterPlanFormat; uploadFormat: RasterPlanFormat }) | null>(null);
  const [takeoffStep, setTakeoffStep] = useState<"calibrate" | "check" | "capture">("calibrate");
  const [pickPts, setPickPts] = useState<PxPoint[]>([]);
  const [knownLenInput, setKnownLenInput] = useState(units === "imperial" ? "12" : "4");
  const [calibration, setCalibration] = useState<ScaleCalibration | null>(null);
  const [provenance, setProvenance] = useState<ScaleProvenance | null>(null);
  const [captureKind, setCaptureKind] = useState<Room["kind"]>("living");
  const [capturedRooms, setCapturedRooms] = useState<CapturedRoomDraft[]>([]);

  useEffect(() => () => {
    void pdfHandleRef.current?.destroy();
    pdfHandleRef.current = null;
  }, []);

  const format = selectedFile ? detectFloorplanFormat(selectedFile) : null;
  const isRaster = isRasterPlanFormat(format);

  function resetAll() {
    setPlan(null);
    setSourceImage("");
    setSelectedPreviewUrl("");
    setError("");
    setEditDoors(false);
    setEdit2dMode(false);
    setActiveSheet(null);
    setPdfThumbs([]);
    setPickPts([]);
    setCalibration(null);
    setProvenance(null);
    setCapturedRooms([]);
    void pdfHandleRef.current?.destroy();
    pdfHandleRef.current = null;
  }

  async function selectPdfPage(handle: BrowserPdfHandle, pageNumber: number) {
    setBusy(true);
    setError("");
    try {
      const rendered = await handle.renderPage(pageNumber);
      setActiveSheet({ ...rendered, sourceFormat: "pdf", uploadFormat: "png" });
      setPickPts([]);
      setCapturedRooms([]);
      if (rendered.detectedScale) {
        const cal = calibrateFromRatio(rendered.detectedScale.ratio, rendered.dpi, {
          labelText: rendered.detectedScale.label,
          pageNumber,
        });
        setCalibration(cal);
        setProvenance(createProvenance(cal, "pdf", { sourceName: fileName, pageNumber }));
        setTakeoffStep("capture");
      } else {
        setCalibration(null);
        setProvenance(null);
        setTakeoffStep("calibrate");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleFileSelect(file: File | null) {
    resetAll();
    if (!file) {
      setSelectedFile(null);
      setFileName("");
      return;
    }
    const detected = detectFloorplanFormat(file);
    if (!detected) {
      setSelectedFile(null);
      setFileName("");
      setError(t("unsupportedFile"));
      return;
    }
    setSelectedFile(file);
    setFileName(file.name);
    if (isRasterPlanFormat(detected)) {
      setSelectedPreviewUrl(URL.createObjectURL(file));
      return;
    }
    if (detected !== "pdf") return;

    setBusy(true);
    setError("");
    try {
      const handle = await openPdfInBrowser(await file.arrayBuffer());
      pdfHandleRef.current = handle;
      if (handle.info.pageCount === 1) {
        await selectPdfPage(handle, 1);
      } else {
        const thumbs: Array<{ pageNumber: number; url: string; scaleLabel?: string }> = [];
        for (const p of handle.info.pages.slice(0, 12)) {
          const url = await handle.renderThumbnail(p.pageNumber, 160);
          thumbs.push({ pageNumber: p.pageNumber, url, scaleLabel: p.detectedScale?.label });
        }
        setPdfThumbs(thumbs);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (initialFile) {
      void handleFileSelect(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  async function openRasterInteractive() {
    if (!selectedFile) return;
    setBusy(true);
    setError("");
    try {
      const sheet = await rasterFileToTakeoff(selectedFile);
      setActiveSheet({
        pageNumber: 1,
        width: sheet.width,
        height: sheet.height,
        dpi: 150,
        scale: 1,
        dataUrl: sheet.dataUrl,
        raster: sheet.raster,
        pngBlob: sheet.uploadBlob,
        detectedScale: null,
        sourceFormat: sheet.sourceFormat,
        uploadFormat: sheet.uploadFormat,
      });
      setTakeoffStep("calibrate");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function recognize(form: HTMLFormElement) {
    const data = new FormData(form);
    const formFile = data.get("plan");
    const file = selectedFile ?? (formFile instanceof File && formFile.size ? formFile : null);
    if (!file || !file.size) return;
    const detected = detectFloorplanFormat(file);
    if (!detected) {
      setError(t("unsupportedFile"));
      return;
    }
    if (detected === "pdf") {
      await handleFileSelect(file);
      return;
    }
    setBusy(true);
    setError("");
    let preparedPreviewUrl = "";
    try {
      let uploadBlob: Blob = file;
      let uploadFormat: string = detected;
      if (isRasterPlanFormat(detected)) {
        const prepared = await prepareRasterPlanUpload(file);
        uploadBlob = prepared.blob;
        uploadFormat = prepared.format;
        preparedPreviewUrl = prepared.previewUrl;
      }
      const query = new URLSearchParams({ format: uploadFormat });
      const width = String(data.get("width") ?? "").trim();
      // 英制用户填英尺，接口按米收
      if (width) query.set("width", units === "imperial" ? String(Math.round(metresFromBig(Number(width), "imperial") * 1000) / 1000) : width);
      const res = await fetch(`/api/floorplan/import?${query}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: uploadBlob });
      const body = await res.json().catch(() => ({}));
      if (
        handleAuthRequired(res, body, {
          actionLabel: t("recognize"),
          onAuthed: () => {
            void recognize(form);
          },
        })
      ) {
        if (preparedPreviewUrl) URL.revokeObjectURL(preparedPreviewUrl);
        return;
      }
      if (!res.ok) throw new Error(body.error);
      setPlan(body);
      setSourceImage(isRasterPlanFormat(detected) ? preparedPreviewUrl : "");
      setConfirmed(false);
    } catch (e) {
      if (preparedPreviewUrl) URL.revokeObjectURL(preparedPreviewUrl);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function handleTakeoffClick(event: MouseEvent<SVGSVGElement>) {
    if (!activeSheet || busy) return;
    const svg = event.currentTarget;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;
    const loc = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
    const pt: PxPoint = {
      x: Math.max(0, Math.min(activeSheet.width - 1, loc.x)),
      y: Math.max(0, Math.min(activeSheet.height - 1, loc.y)),
    };
    setError("");

    if (takeoffStep === "calibrate" || takeoffStep === "check") {
      setPickPts((prev) => (prev.length >= 2 ? [pt] : [...prev, pt]));
      return;
    }

    // One-click room capture mode
    const activeCal = calibration ?? calibrateFromPageWidth(activeSheet.width, 10, { pageNumber: activeSheet.pageNumber, dpi: activeSheet.dpi });
    if (!calibration) {
      setCalibration(activeCal);
      setProvenance(createProvenance(activeCal, activeSheet.sourceFormat, { sourceName: fileName, pageNumber: activeSheet.pageNumber }));
    }
    const result = captureRoomAtPoint(activeSheet.raster, pt, { calibration: activeCal });
    if (!result.ok || result.pixelPolygon.length < 3 || !result.areaM2) {
      setError(t("captureFailed"));
      return;
    }
    setCapturedRooms((prev) => [
      ...prev,
      { id: `cap-${prev.length + 1}-${Date.now()}`, kind: captureKind, pixelPolygon: result.pixelPolygon, areaM2: result.areaM2! },
    ]);
  }

  function applyTwoPointScale() {
    if (!activeSheet || pickPts.length !== 2) return;
    const rawVal = Number(knownLenInput);
    if (!Number.isFinite(rawVal) || rawVal <= 0) return;
    const metres = units === "imperial" ? metresFromBig(rawVal, "imperial") : rawVal;
    try {
      const cal = calibrateFromTwoPoints(pickPts[0], pickPts[1], metres, {
        pageNumber: activeSheet.pageNumber,
        dpi: activeSheet.dpi,
      });
      setCalibration(cal);
      setProvenance(createProvenance(cal, activeSheet.sourceFormat, { sourceName: fileName, pageNumber: activeSheet.pageNumber }));
      setPickPts([]);
      setTakeoffStep("capture");
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function runDimensionCheck() {
    if (!calibration || !provenance || pickPts.length !== 2) return;
    const rawVal = Number(knownLenInput);
    if (!Number.isFinite(rawVal) || rawVal <= 0) return;
    const metres = units === "imperial" ? metresFromBig(rawVal, "imperial") : rawVal;
    try {
      const check = verifyDimensionCheck(pickPts[0], pickPts[1], metres, calibration);
      setProvenance(appendDimensionCheck(provenance, check));
      setPickPts([]);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function autoRecognizeActiveSheet() {
    if (!activeSheet?.pngBlob) return;
    setBusy(true);
    setError("");
    try {
      const cal = calibration ?? calibrateFromPageWidth(activeSheet.width, 10, { pageNumber: activeSheet.pageNumber, dpi: activeSheet.dpi });
      const widthM = Math.max(1, Math.min(60, Math.round(activeSheet.width * cal.metresPerPixel * 100) / 100));
      const query = new URLSearchParams({ format: activeSheet.uploadFormat, width: String(widthM) });
      const res = await fetch(`/api/floorplan/import?${query}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: activeSheet.pngBlob,
      });
      const body = await res.json().catch(() => ({}));
      if (
        handleAuthRequired(res, body, {
          actionLabel: t("autoRecognizePage"),
          onAuthed: () => {
            void autoRecognizeActiveSheet();
          },
        })
      ) {
        return;
      }
      if (!res.ok) throw new Error(body.error);
      const normalized = validateImportedPlan({
        ...body,
        format: activeSheet.sourceFormat,
        scaleProvenance: provenance ?? createProvenance(cal, activeSheet.sourceFormat, { sourceName: fileName, pageNumber: activeSheet.pageNumber }),
      });
      setPlan(normalized);
      setSourceImage(activeSheet.dataUrl);
      setConfirmed(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function finalizeCapturedRooms() {
    if (!activeSheet || !capturedRooms.length) return;
    const cal = calibration ?? calibrateFromPageWidth(activeSheet.width, 10, { pageNumber: activeSheet.pageNumber, dpi: activeSheet.dpi });
    const allPts = capturedRooms.flatMap((r) => r.pixelPolygon);
    const origin: PxPoint = {
      x: Math.min(...allPts.map((p) => p.x)),
      y: Math.min(...allPts.map((p) => p.y)),
    };
    try {
      const built = validateImportedPlan({
        format: activeSheet.sourceFormat,
        rooms: capturedRooms.map((r) => ({
          kind: r.kind,
          polygon: r.pixelPolygon.map((p) => pixelToWorld(p, origin, cal)),
        })),
        doors: [],
        wallClues: [],
        scaleProvenance: provenance ?? createProvenance(cal, activeSheet.sourceFormat, { sourceName: fileName, pageNumber: activeSheet.pageNumber }),
      });
      setPlan(built);
      setSourceImage(activeSheet.dataUrl);
      setConfirmed(false);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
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
      const param = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
      gap = dist;
      closest = { x: a.x + param * dx, z: a.z + param * dz };
    });
    if (closest && plan.doors.length < 72) {
      const at: Pt = closest;
      setPlan({ ...plan, doors: [...plan.doors, { ...at, id: crypto.randomUUID(), rad: 0 }] });
      setConfirmed(false);
    }
  }

  const lastCheck = provenance?.checks[provenance.checks.length - 1];

  return (
    <Modal title={t("upload")} onClose={busy ? () => {} : onClose} closeLabel={t("close")}>
      {!plan && !activeSheet && pdfThumbs.length === 0 ? (
        <form
          className={`plan-upload${dragOver ? " over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); if (!busy) setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (busy) return;
            void handleFileSelect(e.dataTransfer.files?.[0] ?? null);
          }}
          onSubmit={(e) => { e.preventDefault(); void recognize(e.currentTarget); }}
        >
          <p className="muted small" style={{ margin: 0 }}>{t("dropOrChoose")}</p>
          <label>{t("file")}<input name="plan" type="file" accept={FLOORPLAN_UPLOAD_ACCEPT} required={!selectedFile} disabled={busy} onChange={(e) => void handleFileSelect(e.target.files?.[0] ?? null)} /></label>
          {selectedPreviewUrl && (
            <div className="plan-selected-preview" data-testid="plan-upload-preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="plan-original" src={selectedPreviewUrl} alt={fileName || t("original")} style={{ maxHeight: 220, objectFit: "contain" }} />
              {fileName && <small className="muted">{fileName}</small>}
            </div>
          )}
          {format !== "pdf" && (
            <label>{t(units === "imperial" ? "widthFt" : "width")}<input name="width" type="number" min={units === "imperial" ? 3 : 1} max={units === "imperial" ? 200 : 60} step="any" required={isRaster} disabled={busy} /></label>
          )}
          <p>{t("scale")}</p>
          {isRaster && <p>{t("vision")}</p>}
          {busy && format === "pdf" && <p>{t("loadingPdf")}</p>}
          <div className="plan-toolbar">
            {format !== "pdf" && <button className="btn primary" disabled={busy}>{t(busy ? "recognizing" : "recognize")}</button>}
            {isRaster && selectedFile && (
              <button type="button" className="btn" disabled={busy} onClick={() => void openRasterInteractive()}>
                {t("openInteractive")}
              </button>
            )}
          </div>
        </form>
      ) : !plan && !activeSheet && pdfThumbs.length > 0 ? (
        <div className="plan-review">
          <div className="plan-toolbar">
            <h3>{t("pickPage").replace("%s", String(pdfHandleRef.current?.info.pageCount ?? pdfThumbs.length))}</h3>
            <button type="button" className="btn small-btn" disabled={busy} onClick={resetAll}>{t("retry")}</button>
          </div>
          <div className="pdf-page-grid">
            {pdfThumbs.map((thumb) => (
              <button
                key={thumb.pageNumber}
                type="button"
                className="pdf-page-card"
                disabled={busy}
                onClick={() => pdfHandleRef.current && void selectPdfPage(pdfHandleRef.current, thumb.pageNumber)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={thumb.url} alt={t("pageNum").replace("%s", String(thumb.pageNumber))} />
                <span>{t("pageNum").replace("%s", String(thumb.pageNumber))}</span>
                {thumb.scaleLabel && <small>{t("detectedScale").replace("%s", thumb.scaleLabel)}</small>}
              </button>
            ))}
          </div>
        </div>
      ) : !plan && activeSheet ? (
        <div className="plan-review">
          <div className="plan-toolbar">
            <button type="button" className={`btn small-btn ${takeoffStep === "calibrate" ? "primary" : ""}`} onClick={() => { setTakeoffStep("calibrate"); setPickPts([]); }}>
              {t("stepCalibrate")}
            </button>
            <button type="button" className={`btn small-btn ${takeoffStep === "check" ? "primary" : ""}`} disabled={!calibration} onClick={() => { setTakeoffStep("check"); setPickPts([]); }}>
              {t("stepCheck")}
            </button>
            <button type="button" className={`btn small-btn ${takeoffStep === "capture" ? "primary" : ""}`} onClick={() => { setTakeoffStep("capture"); setPickPts([]); }}>
              {t("stepCapture")}
            </button>
            <button type="button" className="btn small-btn" disabled={busy} onClick={resetAll}>{t("retry")}</button>
          </div>

          <p>{t(takeoffStep === "calibrate" ? "calibrateHint" : takeoffStep === "check" ? "checkHint" : "captureHint")}</p>

          {calibration && (
            <div className="plan-toolbar">
              <span className="chip ok">{t("scaleReady").replace("%s", calibration.pixelsPerMetre.toFixed(1))}</span>
              {lastCheck && (
                <span className={`chip ${lastCheck.status === "pass" ? "ok" : lastCheck.status === "warn" ? "warn" : ""}`}>
                  {t(lastCheck.status === "pass" ? "checkPass" : lastCheck.status === "warn" ? "checkWarn" : "checkFail").replace("%s", lastCheck.errorPct.toFixed(1))}
                </span>
              )}
            </div>
          )}

          <div className="takeoff-stage">
            <svg
              className="plan-diagram plan-diagram-pick takeoff-svg"
              viewBox={`0 0 ${activeSheet.width} ${activeSheet.height}`}
              onClick={handleTakeoffClick}
              role="img"
              aria-label={t("stepCapture")}
            >
              <image href={activeSheet.dataUrl} x={0} y={0} width={activeSheet.width} height={activeSheet.height} />
              {capturedRooms.map((r, idx) => (
                <g key={r.id}>
                  <polygon
                    points={r.pixelPolygon.map((p) => `${p.x},${p.y}`).join(" ")}
                    fill="rgba(42, 111, 82, 0.24)"
                    stroke="#2a6f52"
                    strokeWidth={3}
                    vectorEffect="non-scaling-stroke"
                  />
                  <text
                    x={r.pixelPolygon.reduce((s, p) => s + p.x, 0) / r.pixelPolygon.length}
                    y={r.pixelPolygon.reduce((s, p) => s + p.y, 0) / r.pixelPolygon.length}
                    textAnchor="middle"
                    fontSize={Math.max(14, activeSheet.width / 42)}
                    fill="#163b2b"
                    fontWeight={600}
                  >
                    {idx + 1} · {fmtArea(r.areaM2, units)}
                  </text>
                </g>
              ))}
              {pickPts.length === 2 && (
                <line
                  x1={pickPts[0].x}
                  y1={pickPts[0].y}
                  x2={pickPts[1].x}
                  y2={pickPts[1].y}
                  stroke={takeoffStep === "check" ? "#d57527" : "#205baa"}
                  strokeWidth={3}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {pickPts.map((pt, i) => (
                <circle key={i} cx={pt.x} cy={pt.y} r={Math.max(5, activeSheet.width / 160)} fill={takeoffStep === "check" ? "#d57527" : "#205baa"} stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              ))}
            </svg>
          </div>

          {(takeoffStep === "calibrate" || takeoffStep === "check") && (
            <div className="plan-toolbar">
              <label className="plan2d-inline">
                <span>{t("knownLength").replace("%s", bigUnit(units))}</span>
                <input type="number" step="any" min={0.1} max={200} value={knownLenInput} onChange={(e) => setKnownLenInput(e.target.value)} style={{ width: 90 }} />
              </label>
              {takeoffStep === "calibrate" ? (
                <>
                  <button type="button" className="btn small-btn primary" disabled={pickPts.length !== 2} onClick={applyTwoPointScale}>{t("applyScale")}</button>
                  {activeSheet.detectedScale && (
                    <button
                      type="button"
                      className="btn small-btn"
                      onClick={() => {
                        const cal = calibrateFromRatio(activeSheet.detectedScale!.ratio, activeSheet.dpi, {
                          labelText: activeSheet.detectedScale!.label,
                          pageNumber: activeSheet.pageNumber,
                        });
                        setCalibration(cal);
                        setProvenance(createProvenance(cal, activeSheet.sourceFormat, { sourceName: fileName, pageNumber: activeSheet.pageNumber }));
                        setTakeoffStep("capture");
                      }}
                    >
                      {t("applyDetectedScale").replace("%s", activeSheet.detectedScale.label)}
                    </button>
                  )}
                </>
              ) : (
                <button type="button" className="btn small-btn primary" disabled={pickPts.length !== 2 || !calibration} onClick={runDimensionCheck}>{t("verifyScale")}</button>
              )}
              {pickPts.length > 0 && <button type="button" className="btn small-btn" onClick={() => setPickPts([])}>{t("clearPoints")}</button>}
            </div>
          )}

          {takeoffStep === "capture" && (
            <div className="plan-toolbar">
              <label className="plan2d-inline">
                <span>{t("roomKindLabel")}</span>
                <select value={captureKind} onChange={(e) => setCaptureKind(e.target.value as Room["kind"])}>
                  {ROOM_KINDS.map((k) => <option key={k} value={k}>{t(k)}</option>)}
                </select>
              </label>
              <button type="button" className="btn small-btn" disabled={busy || !activeSheet.pngBlob} onClick={() => void autoRecognizeActiveSheet()}>
                {t(busy ? "recognizing" : "autoRecognizePage")}
              </button>
              <button type="button" className="btn small-btn primary" disabled={!capturedRooms.length || busy} onClick={finalizeCapturedRooms}>
                {t("proceedReview")}
              </button>
            </div>
          )}

          {capturedRooms.length > 0 && (
            <div className="plan-room-list">
              <strong>{t("capturedCount").replace("%s", String(capturedRooms.length))}</strong>
              {capturedRooms.map((r, i) => (
                <div key={r.id} className="plan-toolbar">
                  <span>{i + 1}. {t(r.kind)} · {fmtArea(r.areaM2, units)}</span>
                  <button type="button" className="btn small-btn" onClick={() => setCapturedRooms((prev) => prev.filter((x) => x.id !== r.id))}>
                    {t("removeRoom")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : plan ? (
        <div className="plan-review">
          <div className="plan-toolbar">
            <h3>{t("review")} · {fmtArea(plan.rooms.reduce((sum, room) => sum + room.area, 0), units)}</h3>
            <button className="btn small-btn" disabled={busy} onClick={resetAll}>{t("retry")}</button>
            <ExportPlanButtons
              fp={plan}
              lang={lang}
              units={units}
              dxfLabel={t("exportDxf")}
              pdfLabel={t("exportPdf")}
              title={plan.name[lang]}
              filenameBase="kanshan-imported-plan"
            />
          </div>

          <div className="plan-toolbar">
            <label><input type="checkbox" checked={showDims} onChange={(e) => setShowDims(e.target.checked)} /> {t("showDims")}</label>
            <label><input type="checkbox" checked={edit2dMode} onChange={(e) => { setEdit2dMode(e.target.checked); if (e.target.checked) setEditDoors(false); }} /> {t("edit2d")}</label>
            {!edit2dMode && <label><input type="checkbox" checked={editDoors} onChange={(e) => setEditDoors(e.target.checked)} /> {t("door")}</label>}
          </div>

          {edit2dMode ? (
            <Plan2DEditor
              fp={plan}
              lang={lang}
              units={units}
              onChange={(next) => {
                setPlan({ ...plan, ...next });
                setConfirmed(false);
              }}
            />
          ) : (
            <PlanDiagram fp={plan} lang={lang} showDimensions={showDims} units={units} onPick={editDoors && !busy ? doorAt : undefined} />
          )}

          <p>{fmtRoomLen(plan.bounds.maxX - plan.bounds.minX, units)} × {fmtRoomLen(plan.bounds.maxZ - plan.bounds.minZ, units)}</p>
          {sourceImage && <details>
            <summary>{t("original")}</summary>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="plan-original" src={sourceImage} alt={t("original")} />
          </details>}
          <p>{t("structural")}</p>
          {editDoors && !edit2dMode && <p>{t("doors")}</p>}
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
      ) : null}
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>
  );
}

type PlanMepLayers = { power: boolean; data: boolean; cold: boolean; hot: boolean; drain: boolean; heating: boolean };

function MepPlanOverlaySvg({
  fp,
  elec,
  plumb,
  heat,
  layers,
  lang,
}: {
  fp: Drawing;
  elec: ReturnType<typeof electricalPlan>;
  plumb: ReturnType<typeof plumbingPlan>;
  heat?: ReturnType<typeof heatingPlan> | null;
  layers: PlanMepLayers;
  lang: Lang;
}) {
  const t = translate(lang);
  const { minX, minZ, maxX, maxZ } = fp.bounds;
  const span = Math.max(maxX - minX, maxZ - minZ, 1);
  const crossings = useMemo(
    () =>
      detectMepCrossings({
        circuits: layers.power ? elec.circuits : [],
        dataRoute: layers.data ? elec.dataRoute : undefined,
        plumbingRuns: plumb.runs.filter(
          (r) => (r.system === "cold" && layers.cold) || (r.system === "hot" && layers.hot),
        ),
      }),
    [elec.circuits, elec.dataRoute, plumb.runs, layers],
  );
  const risers = useMemo(() => {
    const map = new Map<string, { id: string; x: number; z: number; color: string; label: string }>();
    for (const r of [...(elec.risers ?? []), ...(plumb.risers ?? [])]) {
      map.set(r.id, { id: r.id, x: r.x, z: r.z, color: r.color, label: r.label[lang] });
    }
    return [...map.values()];
  }, [elec.risers, plumb.risers, lang]);

  return (
    <g className="plan-mep-overlay">
      {/* Strong power orthogonal multi-lane conduits */}
      {layers.power &&
        elec.circuits.flatMap((c) =>
          c.segments
            .filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.008)
            .map((s, i) => (
              <line
                key={`mp-${c.id}-${i}`}
                x1={s.a.x}
                y1={s.a.z}
                x2={s.b.x}
                y2={s.b.z}
                stroke={CLASS_COLOUR[c.cls]}
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeOpacity={0.85}
                vectorEffect="non-scaling-stroke"
              />
            )),
        )}
      {/* Weak power Cat6 */}
      {layers.data &&
        elec.dataRoute?.segments
          .filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.008)
          .map((s, i) => (
            <line
              key={`md-${i}`}
              x1={s.a.x}
              y1={s.a.z}
              x2={s.b.x}
              y2={s.b.z}
              stroke={CLASS_COLOUR.data}
              strokeWidth={1.6}
              strokeDasharray="5 3"
              strokeLinecap="round"
              strokeOpacity={0.88}
              vectorEffect="non-scaling-stroke"
            />
          ))}
      {/* Cold, hot & sloped gravity drainage */}
      {plumb.runs.flatMap((r) => {
        if (r.system === "cold" && !layers.cold) return [];
        if (r.system === "hot" && !layers.hot) return [];
        if (r.system === "drain" && !layers.drain) return [];
        const col = r.system === "hot" ? "#EF4444" : r.system === "cold" ? "#2563EB" : "#64748B";
        return r.segments
          .filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.008)
          .map((s, i) => (
            <line
              key={`mw-${r.id}-${i}`}
              x1={s.a.x}
              y1={s.a.z}
              x2={s.b.x}
              y2={s.b.z}
              stroke={col}
              strokeWidth={r.system === "drain" ? 2.4 : 1.8}
              strokeDasharray={r.system === "drain" ? "6 3" : undefined}
              strokeLinecap="round"
              strokeOpacity={0.88}
              vectorEffect="non-scaling-stroke"
            />
          ));
      })}
      {/* UFH connected supply/return trunks & coils */}
      {layers.heating &&
        heat?.enabled &&
        heat.loops.map((loop) => (
          <g key={`mh-${loop.id}`}>
            {loop.supplySegments.map((s, i) => (
              <line key={`hs-${i}`} x1={s.a.x} y1={s.a.z} x2={s.b.x} y2={s.b.z} stroke="#EA580C" strokeWidth={1.4} vectorEffect="non-scaling-stroke" opacity={0.85} />
            ))}
            {loop.segments.map((s, i) => (
              <line key={`hc-${i}`} x1={s.a.x} y1={s.a.z} x2={s.b.x} y2={s.b.z} stroke="#F97316" strokeWidth={1.1} vectorEffect="non-scaling-stroke" opacity={0.7} />
            ))}
            {loop.returnSegments.map((s, i) => (
              <line key={`hr-${i}`} x1={s.a.x} y1={s.a.z} x2={s.b.x} y2={s.b.z} stroke="#0284C7" strokeWidth={1.4} strokeDasharray="4 2" vectorEffect="non-scaling-stroke" opacity={0.82} />
            ))}
          </g>
        ))}
      {/* Crossing bridge symbols (⌒ + silver ring) */}
      {crossings.map((cr) => (
        <g key={cr.id}>
          <circle
            cx={cr.x}
            cy={cr.z}
            r={span * 0.014}
            fill={cr.kind === "power_data_bridge" ? "#E2E8F0" : cr.codeCompliant ? "#DCFCE7" : "#FEE2E2"}
            stroke={cr.kind === "power_data_bridge" ? "#D97706" : cr.codeCompliant ? "#16A34A" : "#DC2626"}
            strokeWidth={1.6}
            vectorEffect="non-scaling-stroke"
          >
            <title>{`${t("crossingBadge")}: ${cr.note[lang]}`}</title>
          </circle>
          {cr.kind === "power_data_bridge" && (
            <path
              d={`M ${cr.x - span * 0.008} ${cr.z + span * 0.003} Q ${cr.x} ${cr.z - span * 0.01} ${cr.x + span * 0.008} ${cr.z + span * 0.003}`}
              fill="none"
              stroke="#B45309"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </g>
      ))}
      {/* Riser / stack drop symbols (◎) */}
      {plumb.stacks.map((st, idx) => (
        <g key={`rs-${st.id}`}>
          <circle cx={st.at.x} cy={st.at.z} r={span * 0.018} fill="none" stroke="#475569" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
          <circle cx={st.at.x} cy={st.at.z} r={span * 0.008} fill="#475569" vectorEffect="non-scaling-stroke">
            <title>{`${t("stack")} S${idx + 1}`}</title>
          </circle>
        </g>
      ))}
      {risers.map((r) => (
        <g key={`mr-${r.id}`}>
          <circle cx={r.x} cy={r.z} r={span * 0.022} fill="none" stroke={r.color} strokeDasharray="3 2" strokeWidth={1.6} vectorEffect="non-scaling-stroke">
            <title>{`${t("riserBadge")}: ${r.label}`}</title>
          </circle>
        </g>
      ))}
      {/* Auto-inferred origin badges (dashed outline to distinguish from manual marks) */}
      {elec.panel && (
        <g>
          <rect
            x={elec.panel.at.x - span * 0.021}
            y={elec.panel.at.z - span * 0.014}
            width={span * 0.042}
            height={span * 0.028}
            rx={span * 0.004}
            fill="#0F172A"
            stroke={elec.originsInferred ? "#F59E0B" : "#fff"}
            strokeDasharray={elec.originsInferred ? "3 2" : undefined}
            strokeWidth={1.4}
            vectorEffect="non-scaling-stroke"
          />
          <text x={elec.panel.at.x} y={elec.panel.at.z + span * 0.007} textAnchor="middle" fontSize={span * 0.017} fill="#fff">DB</text>
        </g>
      )}
      {elec.networkBox && (
        <g>
          <rect
            x={elec.networkBox.at.x - span * 0.023}
            y={elec.networkBox.at.z - span * 0.014}
            width={span * 0.046}
            height={span * 0.028}
            rx={span * 0.004}
            fill="#7C3AED"
            stroke="#fff"
            strokeWidth={1.2}
            vectorEffect="non-scaling-stroke"
          />
          <text x={elec.networkBox.at.x} y={elec.networkBox.at.z + span * 0.007} textAnchor="middle" fontSize={span * 0.016} fill="#fff">NET</text>
        </g>
      )}
      {plumb.supply && (
        <g>
          <rect
            x={plumb.supply.at.x - span * 0.02}
            y={plumb.supply.at.z - span * 0.014}
            width={span * 0.04}
            height={span * 0.028}
            rx={span * 0.004}
            fill={PLUMB_COLOUR.cold}
            stroke="#fff"
            strokeWidth={1.2}
            vectorEffect="non-scaling-stroke"
          />
          <text x={plumb.supply.at.x} y={plumb.supply.at.z + span * 0.007} textAnchor="middle" fontSize={span * 0.016} fill="#fff">IN</text>
        </g>
      )}
    </g>
  );
}

export function UtilityEditor({
  fp,
  initial,
  initialKind,
  lang,
  locked = false,
  onSave,
  design,
  catalog,
}: {
  fp: Drawing;
  initial: UtilityPoint[];
  initialKind?: UtilityPoint["kind"];
  lang: Lang;
  locked?: boolean;
  onSave: (points: UtilityPoint[]) => Promise<boolean>;
  design?: Design;
  catalog?: Map<string, CatalogItem>;
}) {
  const t = translate(lang);
  const [points, setPoints] = useState(initial);
  const [kind, setKind] = useState<UtilityPoint["kind"]>(initialKind ?? "panel");
  useEffect(() => { if (initialKind) setKind(initialKind); }, [initialKind]);
  const [status, setStatus] = useState<"saving" | "saved" | "failed" | null>(null);
  const [showMepRoutes, setShowMepRoutes] = useState(true);
  const [layers, setLayers] = useState<PlanMepLayers>({ power: true, data: true, cold: true, hot: true, drain: true, heating: true });

  const market = design?.market ?? fp.market ?? "SG";
  const settings: ElectricSettings | undefined = design?.electric;
  const elec = useMemo(
    () =>
      electricalPlan({
        fp,
        placements: design?.placements ?? [],
        utilityPoints: points,
        settings,
        market,
        lookup: (id) => catalog?.get(id),
        levels: design?.levels,
      }),
    [fp, design?.placements, design?.levels, points, settings, market, catalog],
  );
  const plumb = useMemo(
    () => plumbingPlan({ fp, utilityPoints: points, settings, market, levels: design?.levels }),
    [fp, points, settings, market, design?.levels],
  );
  const heat = useMemo(
    () =>
      settings?.heating?.enabled
        ? heatingPlan({ fp, market, settings: settings.heating, utilityPoints: points, shelterRoomId: settings.shelterRoomId, placements: design?.placements, cabinets: design?.cabinets, lookup: (id) => catalog?.get(id) })
        : null,
    [fp, market, settings, points, design?.placements, design?.cabinets, catalog],
  );

  function nearExterior(p: Pt) {
    return fp.rooms.some((r) => r.polygon.some((a, i) => distanceToEdge(p, a, r.polygon[(i + 1) % r.polygon.length]) <= 0.85));
  }

  function change(next: UtilityPoint[]) { setPoints(next); setStatus(null); }
  const toggleLayer = (k: keyof PlanMepLayers) => setLayers((prev) => ({ ...prev, [k]: !prev[k] }));

  return (
    <section className="utility-editor">
      <div className="plan-toolbar">
        <p>{t("source")}</p>
        <select aria-label={t("pointType")} value={kind} disabled={locked} onChange={(e) => setKind(e.target.value as UtilityPoint["kind"])}>
          {UTILITY_KINDS.map((k) => <option key={k} value={k}>{t(k)}</option>)}
        </select>
      </div>
      {(elec.originsInferred || plumb.originsInferred) && (
        <div className="mep-inferred-banner small">
          <span>✦ {t("inferredOriginNote")}</span>
        </div>
      )}
      <div className="plan-toolbar mep-layer-bar">
        <label className="small"><input type="checkbox" checked={showMepRoutes} onChange={(e) => setShowMepRoutes(e.target.checked)} /> {t("mepLayerToggle")}</label>
        {showMepRoutes && (
          <div className="mep-layer-pills">
            {([
              ["power", t("mepPower"), CLASS_COLOUR.lighting],
              ["data", t("mepData"), CLASS_COLOUR.data],
              ["cold", t("mepCold"), "#2563EB"],
              ["hot", t("mepHot"), "#EF4444"],
              ["drain", t("mepDrain"), "#64748B"],
              ...(heat?.enabled ? [["heating", t("mepHeating"), "#EA580C"] as const] : []),
            ] as const).map(([id, lbl, col]) => (
              <button
                key={id}
                type="button"
                className={`mep-pill${layers[id] ? " on" : ""}`}
                aria-pressed={layers[id]}
                onClick={() => toggleLayer(id)}
              >
                <i style={{ background: col }} />{lbl}
              </button>
            ))}
          </div>
        )}
      </div>
      <PlanDiagram fp={fp} lang={lang} points={points} onPick={locked ? undefined : (p) => {
        if (locked || status === "saving") return;
        const inside = fp.rooms.some((r) => pointInPolygon(p, r.polygon));
        if (!inside && !(kind === "ac_outdoor" && nearExterior(p))) return;
        const singleOrigin = kind === "panel" || kind === "supply" || kind === "network" || kind === "ufh_manifold";
        const base = singleOrigin ? points.filter((point) => point.kind !== kind) : points;
        if ((kind === "stack" || kind === "ac_outdoor") && base.filter((pt) => pt.kind === kind).length >= 4) return;
        if (base.length < 48) change([...base, { ...p, kind }]);
      }}>
        {showMepRoutes && <MepPlanOverlaySvg fp={fp} elec={elec} plumb={plumb} heat={heat} layers={layers} lang={lang} />}
      </PlanDiagram>
      <div className="plan-services small">
        {(["panel", "supply", "stack", "network", "ac_outdoor", "ufh_manifold"] as const).map((id) => <span key={id} style={{ color: colours[id] }}>● {t(id)}</span>)}
        <span>⌒ {t("crossingBadge")} ({elec.totals.powerDataBridgeCount})</span>
        <span>◎ {t("riserBadge")}</span>
      </div>
      <div className="plan-toolbar">
        <button className="btn small-btn" disabled={locked || !points.length || status === "saving"} onClick={() => change(points.slice(0, -1))}>{t("undo")}</button>
        <button className="btn small-btn" disabled={locked || !points.length || status === "saving"} onClick={() => change([])}>{t("clear")}</button>
        <button className="btn small-btn primary" disabled={locked || status === "saving"} onClick={async () => {
          if (locked) return;
          setStatus("saving");
          setStatus(await onSave(points) ? "saved" : "failed");
        }}>{t("save")}</button>
        {status && <span role="status">{t(status)}</span>}
      </div>
      <p>{t("caution")}</p>
    </section>
  );
}

export function WallReview({
  fp,
  lang,
  units = "metric",
  placements,
  catalog,
  northDeg,
  design,
}: {
  fp: Drawing;
  lang: Lang;
  units?: Units;
  placements?: Placement[];
  catalog?: CatalogItem[] | Map<string, CatalogItem>;
  northDeg?: number;
  design?: Design;
}) {
  const t = translate(lang);
  const [showDims, setShowDims] = useState(true);
  const [show2d, setShow2d] = useState(false);
  const [showMep, setShowMep] = useState(false);
  const labels = fp.wallClues?.filter((clue) => clue.reason === "label").length ?? 0;
  const thick = fp.wallClues?.filter((clue) => clue.reason === "thick").length ?? 0;
  const catalogItems = useMemo(() => (catalog instanceof Map ? [...catalog.values()] : catalog), [catalog]);
  const catalogMap = useMemo(() => (catalog instanceof Map ? catalog : new Map((catalog ?? []).map((c) => [c.id, c]))), [catalog]);
  const market = design?.market ?? fp.market ?? "SG";
  const elec = useMemo(
    () => (showMep ? electricalPlan({ fp, placements: placements ?? [], utilityPoints: design?.utilityPoints, settings: design?.electric, market, lookup: (id) => catalogMap.get(id), levels: design?.levels }) : null),
    [showMep, fp, placements, design?.utilityPoints, design?.electric, design?.levels, market, catalogMap],
  );
  const plumb = useMemo(
    () => (showMep ? plumbingPlan({ fp, utilityPoints: design?.utilityPoints, settings: design?.electric, market, levels: design?.levels }) : null),
    [showMep, fp, design?.utilityPoints, design?.electric, design?.levels, market],
  );
  const heat = useMemo(
    () => (showMep && design?.electric?.heating?.enabled ? heatingPlan({ fp, market, settings: design.electric.heating, utilityPoints: design.utilityPoints, shelterRoomId: design.electric.shelterRoomId, placements, cabinets: design.cabinets, lookup: (id) => catalogMap.get(id) }) : null),
    [showMep, fp, market, design, placements, catalogMap],
  );

  return (
    <section className="utility-editor">
      <div className="plan-toolbar">
        <label><input type="checkbox" checked={showDims} onChange={(e) => setShowDims(e.target.checked)} /> {t("showDims")}</label>
        <label><input type="checkbox" checked={show2d} onChange={(e) => setShow2d(e.target.checked)} /> {t("edit2d")}</label>
        {!show2d && <label><input type="checkbox" checked={showMep} onChange={(e) => setShowMep(e.target.checked)} /> {t("mepLayerToggle")}</label>}
        <ExportPlanButtons
          fp={fp}
          lang={lang}
          units={units}
          dxfLabel={t("exportDxf")}
          pdfLabel={t("exportPdf")}
          title={fp.name[lang]}
          filenameBase={`kanshan-${fp.id}`}
          placements={placements}
          catalogItems={catalogItems}
          northDeg={northDeg}
        />
      </div>
      {show2d ? (
        <Plan2DEditor fp={fp} lang={lang} units={units} readOnly />
      ) : (
        <PlanDiagram fp={fp} lang={lang} showDimensions={showDims} units={units}>
          {showMep && elec && plumb && (
            <MepPlanOverlaySvg
              fp={fp}
              elec={elec}
              plumb={plumb}
              heat={heat}
              layers={{ power: true, data: true, cold: true, hot: true, drain: true, heating: true }}
              lang={lang}
            />
          )}
        </PlanDiagram>
      )}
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
