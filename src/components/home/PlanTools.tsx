"use client";

import { useEffect, useId, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { DEFAULT_FINISHES, FLOORS, WALLPAPERS } from "@/lib/home/finishes";
import { roomInterior, wallSegments } from "@/lib/home/geometry";
import { classifyFloorplanWall, getEffectiveWallClues, STRUCTURAL_LEGEND_COPY } from "@/lib/home/structuralGuard";
import {
  applyIncludeOutdoor,
  distanceToEdge,
  evaluateFloorplanQuality,
  remapSourceCropForBounds,
  ROOM_KINDS,
  validateImportedPlan,
} from "@/lib/home/importPlan";
import { dragRoomEdgeCoupled, extractEditableWalls, mergeRoomsAcrossWall } from "@/lib/home/wallEdit";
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
import { prepareImageDataUrl, prepareRasterPlanUpload, rasterFileToTakeoff } from "@/lib/home/clientImage";
import { captureRoomAtPoint, type GrayscaleRaster } from "@/lib/home/takeoff/oneclick";
import {
  buildSheetRecognitionQuery,
  openPdfInBrowser,
  type BrowserPdfHandle,
  type RenderedPdfPage,
} from "@/lib/home/takeoff/pdfIngest";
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
import { heatingPathToSvgD, heatingPlan } from "@/lib/home/heating";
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
  type ExcludedOutdoorZone,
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
  uploadSubtitle: [
    "Upload JPG, PNG, WebP, PDF or CAD — AI traces walls & rooms into a 3D plan",
    "上傳常見圖片、PDF 或 CAD，AI 自動識別牆體與房間生成 3D 戶型",
    "画像・PDF・CADをアップロードするとAIが壁と部屋を認識し3D化します",
    "上传常见图片、PDF 或 CAD，AI 自动识别墙体与房间生成 3D 户型",
  ],
  step1Upload: ["Upload drawing", "上傳圖紙", "図面アップロード", "上传图纸"],
  step2Review: ["Recognize & verify", "識房與校對", "認識・確認", "识房与校对"],
  step3Generate: ["Build 3D plan", "生成 3D 戶型", "3D間取り生成", "生成 3D 户型"],
  dropCtaLead: ["Click to upload", "點擊上傳", "クリックして選択", "点击上传"],
  dropCtaTail: [
    ", or drag & drop your floor plan here",
    "，或將戶型圖拖到此處",
    "、または間取り図をここにドロップ",
    "，或将户型图拖到此处",
  ],
  badgeImages: ["JPG / PNG / WebP", "JPG / PNG / WebP", "JPG・PNG・WebP", "JPG / PNG / WebP"],
  badgePdf: ["PDF Multi-page (≤15MB)", "PDF 多頁（≤15MB）", "PDF 複数頁（≤15MB）", "PDF 多页（≤15MB）"],
  badgeCad: ["CAD · DXF / DWG", "CAD · DXF / DWG", "CAD・DXF / DWG", "CAD · DXF / DWG"],
  readyBadge: ["Ready", "已就緒", "準備完了", "已就绪"],
  changeFile: ["Change file", "重新選擇", "ファイル変更", "重新选择"],
  clearFile: ["Clear", "清除", "クリア", "清除"],
  rasterReadyHint: [
    "Supports AI auto-recognition or interactive one-click room capture",
    "支援 AI 自動識別，亦可切換一鍵識房",
    "AI自動認識またはワンクリック部屋取得に対応",
    "支持 AI 自动识别，也可切换一键识房",
  ],
  cadReadyHint: [
    "Reads CAD drawing units & wall layers automatically",
    "自動讀取 CAD 圖紙單位與牆體圖層",
    "CADの図面単位と壁レイヤーを自動で読み込みます",
    "自动读取 CAD 图纸单位与墙体图层",
  ],
  widthLabel: ["Actual plan width", "戶型的實際闊度", "間取り全体の幅", "户型的实际宽度"],
  areaLabel: ["Approx. floor area", "房屋大約面積", "おおよその専有面積", "房屋大致面积"],
  areaOptionalTag: [
    "Optional · Auto-scaled if left blank",
    "選填 · 留空自動估算比例",
    "任意・空欄なら自動推定",
    "选填 · 留空自动估算比例",
  ],
  areaPhMetric: [
    "e.g. 115 (leave blank to auto-estimate)",
    "例如 115，留空則自動估算",
    "例：115（空欄なら自動推定）",
    "例如 115，留空则自动估算",
  ],
  areaPhImperial: [
    "e.g. 1100 sq ft (leave blank to auto)",
    "例如 1100 呎（留空自動）",
    "例：1100 sq ft（空欄で自動）",
    "例如 1100 平方英尺（留空自动）",
  ],
  areaUnitMetric: ["m²", "㎡", "㎡", "㎡"],
  areaUnitImperial: ["sq ft", "平方呎", "sq ft", "平方英尺"],
  orWidthInline: [
    "Or exact width (%s)",
    "或填外框總闊（%s）",
    "または全体幅（%s）",
    "或填外框总宽（%s）",
  ],
  areaPreset75: ["75㎡ · 2-Bed", "75㎡ · 兩房", "75㎡・2LDK", "75㎡ · 两房"],
  areaPreset95: ["95㎡ · 3-Bed", "95㎡ · 剛需三房", "95㎡・3LDK", "95㎡ · 刚需三房"],
  areaPreset115: ["115㎡ · 3-Bed+", "115㎡ · 改善三房", "115㎡・広め3LDK", "115㎡ · 改善三房"],
  areaPreset140: ["140㎡ · 4-Bed", "140㎡ · 大四房", "140㎡・4LDK", "140㎡ · 大四房"],
  onboardingReviewHint: [
    "Tip: Click any room above to adjust its type — you can fine-tune walls & doors anytime inside 3D Studio.",
    "提示：可在上方調整房間類型，進入 3D 工作台後仍可隨時微調尺寸與門窗。",
    "ヒント：上で部屋タイプを変更でき、3Dスタジオ内でもいつでも微調整できます。",
    "提示：可在上方调整房间类型，进入 3D 工作台后仍可随时微调尺寸与门窗。",
  ],
  widthOptionalTag: [
    "Optional · AI auto-estimates scale",
    "選填 · AI 亦會自動估算比例",
    "任意・AIが縮尺を自動推定",
    "选填 · AI 也会自动估算比例",
  ],
  widthPhMetric: [
    "e.g. 11.5 (leave blank to auto-estimate)",
    "例如 11.5，留空則自動估算",
    "例：11.5（空欄なら自動推定）",
    "例如 11.5，留空则自动估算",
  ],
  widthPhImperial: [
    "e.g. 38 (leave blank to auto-estimate)",
    "例如 38，留空則自動估算",
    "例：38（空欄なら自動推定）",
    "例如 38，留空则自动估算",
  ],
  unitMetre: ["m", "m（米）", "m", "m（米）"],
  unitFeet: ["ft", "ft（呎）", "ft", "ft（英尺）"],
  presetAuto: ["Auto", "留空自動", "自動推定", "留空自动"],
  preset2brM: ["9m · 2-Bed", "9m · 兩房", "9m・2LDK", "9m · 两房"],
  preset3brM: ["11.5m · 3-Bed", "11.5m · 三房", "11.5m・3LDK", "11.5m · 三房"],
  preset4brM: ["14m · 4-Bed+", "14m · 大四房", "14m・4LDK+", "14m · 大四房"],
  preset2brFt: ["30ft · 2-Bed", "30ft · 兩房", "30ft・2LDK", "30ft · 两房"],
  preset3brFt: ["38ft · 3-Bed", "38ft · 三房", "38ft・3LDK", "38ft · 三房"],
  preset4brFt: ["46ft · 4-Bed+", "46ft · 大四房", "46ft・4LDK+", "46ft · 大四房"],
  footerTip: [
    "Auto-orients & compresses high-res mobile photos",
    "手機高清拍圖自動糾偏與壓縮",
    "スマホ高画質写真も自動で補正・圧縮",
    "手机高清拍图自动纠偏与压缩",
  ],
  cancel: ["Cancel", "取消", "キャンセル", "取消"],
  scanningTitle: [
    "AI is analyzing your floor plan…",
    "AI 正在識別牆體與房間輪廓…",
    "AIが壁と部屋の輪郭を解析中…",
    "AI 正在识别墙体与房间轮廓…",
  ],
  scanningSub: [
    "Auto-orienting image, tracing walls & detecting doors",
    "正在自動糾偏、追蹤牆體線段並檢測門洞",
    "自動傾き補正・壁トレース・ドア検出を実行中",
    "正在自动纠偏、追踪墙体线段并检测门洞",
  ],
  autoEstimatedBadge: [
    "Auto-scaled %sm wide",
    "已按 %sm 自動估算寬度",
    "幅 %sm で自動推定",
    "已按 %sm 自动估算宽度",
  ],
  roomsSummary: ["%s rooms", "%s 個房間", "%s 室", "%s 个房间"],
  aiDetectedBadge: [
    "AI detected %s rooms & walls",
    "AI 已識別 %s 個房間與牆體輪廓",
    "AIが%s室と壁輪郭を認識",
    "AI 已识别 %s 个房间与墙体轮廓",
  ],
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
  recognize: ["Recognize drawing", "開始識別圖紙", "図面を認識する", "开始识别图纸"],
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
  autoRecognizePage: ["AI auto-recognize page", "AI 自動識別整頁", "AIでページを自動認識", "AI 自动识别整页"],
  pdfPickHint: [
    "Click any page to AI-recognize automatically, or choose manual calibration.",
    "點擊任意頁直接 AI 自動識別，亦可選擇手動校準識房。",
    "ページをクリックするとAIが自動認識します（手動校正も選択可）。",
    "点击任意页直接 AI 自动识别，也可点下方切换手动校准识房。",
  ],
  pdfManualShort: ["Manual calibrate", "手動校準", "手動校正", "手动校准"],
  pdfRetryLoad: ["Retry PDF", "重試載入 PDF", "PDFを再読込", "重试加载 PDF"],
  pdfLoadError: [
    "Could not open this PDF (%s). Try exporting as JPG/PNG or retry.",
    "無法解析該 PDF（%s），請重試或另存為 JPG/PNG 後上傳。",
    "PDFを読み込めませんでした（%s）。再試行するかJPG/PNGで書き出してください。",
    "无法解析该 PDF（%s），请点击重试或另存为 JPG/PNG 后上传。",
  ],
  pdfBackToPages: ["Pick another page", "切換 PDF 頁面", "別ページを選ぶ", "切换 PDF 页面"],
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
  overlayToggle: ["Overlay original", "原圖疊底", "元図面を重ねる", "原图叠底"],
  overlayOpacity: ["Opacity", "透明度", "不透明度", "透明度"],
  drawRoom: ["+ Draw room", "+ 拖框加房間", "+ 部屋枠を追加", "+ 拖框加房间"],
  drawRoomHint: [
    "Drag directly over the floor plan to add a room rectangle (magnetically snaps to neighboring walls).",
    "在底圖上按住拖拽即可框選新增房間（自動吸附相鄰牆線）。",
    "図面上でドラッグして新しい部屋枠を追加（隣接壁に自動吸着）。",
    "在底图上按住左键拖拽即可框选添加新房间（自动吸附相邻墙线）。",
  ],
  dragEdge: ["Align walls", "拖邊對齊", "壁辺を微調整", "拖边对齐"],
  dragEdgeHint: [
    "Drag any blue room edge handle to align walls directly with the original drawing underneath.",
    "拖動藍色房間邊線即可精準對齊底圖牆體。",
    "青い部屋の辺ハンドルをドラッグして元図面の壁に合わせます。",
    "拖动任意蓝色房间边线，直接对照原图底图对齐墙体。",
  ],
  renameRoom: ["Rename room", "重命名房間", "部屋名を変更", "重命名房间"],
  engineVision: ["AI Vision", "AI 視覺識房", "AI視覚認識", "AI 视觉识房"],
  engineCv: ["Enhanced CV", "智能圖形識別", "ローカル高精度認識", "本地精准识图"],
  engineHybrid: ["CV + AI Hybrid", "CV+AI 融合識別", "CV+AI ハイブリッド", "CV+AI 融合识别"],
  engineCad: ["CAD Vector", "CAD 矢量", "CADベクター", "CAD 矢量"],
  reRecognize: ["Re-recognize", "重新識別", "再認識", "重新识别"],
  switchToCv: ["Use local CV", "切換本地精準識圖", "ローカル認識に切替", "切换本地精准识图"],
  switchInteractive: ["Click-to-capture", "原圖一鍵識房", "ワンクリック取得", "原图一键识房"],
  mergeAdjacentLabel: ["Merge adjacent:", "合併相鄰房間：", "隣接室を統合：", "合并相邻房间："],
  qualityAlertTitle: [
    "Recognition needs your review — check highlighted issues against the original underlay before entering 3D:",
    "偵測到識別異常，請對照原圖底圖核對或修正後再進入 3D：",
    "認識結果に確認が必要な項目があります。元図面と照合・修正してから 3D へ進んでください：",
    "检测到以下识别异常，请对照原图底图核对或修正后再进入 3D：",
  ],
  confirmAfterAlert: [
    "I reviewed the warnings and verified room outlines against the original drawing.",
    "我已核對上述異常並對照原圖確認房間輪廓。",
    "警告内容を確認し、元図面と照合しました。",
    "我已核对上述异常并对照原图确认房间轮廓。",
  ],
  detectedAreaBadge: ["Drawing ~%s m²", "圖面標註約 %s㎡", "図面表記 約%s㎡", "图面标注约 %s㎡"],
  outdoorFilteredBanner: [
    "Auto-filtered outdoor zone: %s — keeping indoor spaces only",
    "已自動過濾戶外區：%s，僅保留純室內空間",
    "屋外エリアを自動除外しました：%s（室内空間のみ保持）",
    "已自动过滤户外区：%s，仅保留纯室内空间",
  ],
  outdoorIncludedBanner: [
    "Outdoor zone included: %s (uncheck to restore indoor-only area & budget)",
    "已臨時包含戶外區：%s（取消勾選可恢復純室內面積與預算）",
    "屋外エリアを含めています：%s（チェックを外すと室内のみの面積・予算に戻ります）",
    "已临时包含户外区：%s（取消勾选可恢复纯室内面积与预算）",
  ],
  includeOutdoor: ["Include outdoor", "包含戶外區", "屋外エリアを含める", "包含户外区"],
  lowConfidenceTip: [
    "Faint lines or wide openings detected — original underlay is active so you can quickly draw or align rooms in seconds.",
    "圖紙較淡或牆體缺口較大，已開啟半透明原圖疊底：可用「拖框加房間」或「拖邊對齊」快速修正。",
    "図面が薄い、または開口が大きいため元図面を透過表示しています。「部屋枠を追加」「壁辺を微調整」で素早く修正できます。",
    "图纸较淡或墙体缺口较大，已默认开启半透明原图叠底：可用「拖框加房间」或「拖边对齐」几秒拉齐！",
  ],
  overlapHint: [
    "That box overlaps an existing room. Draw in an open area or delete the mismatched room first.",
    "新框與已有房間重疊，請在空白區域拉框，或先刪除誤識房間。",
    "既存の部屋と重なっています。空きエリアで描くか、誤認識の部屋を先に削除してください。",
    "新框与已有房间重叠，请在空白区域拉框，或先删除误识房间。",
  ],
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
  createNow3d: ["Confirm Plan & Enter 3D →", "確認戶型，立即進入 3D →", "間取りを確定して 3D へ →", "确认户型，立即进入 3D →"],
  importDraftOnly: ["Import draft & customize", "僅匯入草圖先調設定", "下書き取込して詳細設定", "仅导入草图先调设置"],
  creating3d: ["Generating 3D home…", "正在生成 3D 戶型…", "3D間取りを生成中…", "正在生成 3D 户型…"],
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function Modal({
  children,
  title,
  subtitle,
  wide = false,
  headerExtra,
  onClose,
  closeLabel,
  disableBackdropClose = false,
}: {
  children: ReactNode;
  title: string;
  subtitle?: string;
  wide?: boolean;
  headerExtra?: ReactNode;
  onClose: () => void;
  closeLabel: string;
  disableBackdropClose?: boolean;
}) {
  return (
    <dialog
      className={`plan-dialog plan-import-dialog${wide ? " is-wide" : ""}`}
      tabIndex={-1}
      ref={(node) => {
        if (node && !node.open) {
          node.showModal();
          node.focus({ preventScroll: true });
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (!disableBackdropClose && event.target === event.currentTarget) {
          onClose();
        }
      }}
      aria-label={title}
    >
      <div className="pi-shell">
        <header className="pi-header">
          <div className="pi-header-lead">
            <span className="pi-brand-badge" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="M3 12h8v9" />
                <path d="M13 3v6h8" />
                <path d="M11 16a4 4 0 0 1 4-4" strokeDasharray="2 2" />
              </svg>
            </span>
            <div className="pi-header-text">
              <h2>{title}</h2>
              {subtitle && <p className="pi-subtitle">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            className="pi-close-btn"
            onClick={onClose}
            aria-label={closeLabel}
            title={closeLabel}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </header>
        {headerExtra}
        {children}
      </div>
    </dialog>
  );
}

export type Drawing = Floorplan & Partial<Pick<ImportedFloorplan, "wallClues" | "scaleProvenance" | "recognition">>;
type DiagramRoutes = ReturnType<typeof utilityRoutes>;
const colours: Record<UtilityPoint["kind"], string> = {
  panel: "#955315", power: "#955315",
  supply: "#205baa", water: "#205baa",
  stack: "#137564", drain: "#137564",
  network: "#7c3aed",
  ac_outdoor: "#0f766e",
  ufh_manifold: "#ea580c",
};

const ROOM_OVERLAY_FILL: Partial<Record<Room["kind"], string>> = {
  living: "#fef3c7",
  dining: "#fde68a",
  bedroom: "#e0e7ff",
  kitchen: "#dcfce7",
  bathroom: "#dbeafe",
  balcony: "#d1fae5",
  study: "#ede9fe",
  genkan: "#f3f4f6",
  courtyard: "#bbf7d0",
  terrace: "#d9f99d",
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
  revealRooms = false,
  underlayImage,
  underlayOpacity = 0,
  underlayRect,
  interactiveMode = false,
  onPointerDownSvg,
  onPointerMoveSvg,
  onPointerUpSvg,
  children,
}: {
  fp: Drawing;
  lang: Lang;
  points?: UtilityPoint[];
  routes?: DiagramRoutes;
  onPick?: (p: Pt) => void;
  showDimensions?: boolean;
  units?: Units;
  revealRooms?: boolean;
  underlayImage?: string;
  underlayOpacity?: number;
  underlayRect?: { x: number; y: number; w: number; h: number } | null;
  interactiveMode?: boolean;
  onPointerDownSvg?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerMoveSvg?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerUpSvg?: (event: PointerEvent<SVGSVGElement>) => void;
  children?: ReactNode;
}) {
  const { minX, minZ, maxX, maxZ } = fp.bounds;
  const span = Math.max(maxX - minX, maxZ - minZ, 1);
  const inset = showDimensions ? Math.max(1.35, span * 0.14) : span * 0.08;
  const walls = useMemo(() => wallSegments(fp), [fp]);
  const dims = useMemo(() => (showDimensions ? computeDimensionChains(fp, { units }) : []), [fp, showDimensions, units]);
  const t = translate(lang);
  const hasUnderlay = Boolean(underlayImage && underlayRect && underlayOpacity > 0.01);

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
    <svg
      className={`plan-diagram${onPick || interactiveMode ? " plan-diagram-pick" : ""}${hasUnderlay ? " has-underlay" : ""}`}
      viewBox={`${minX - inset} ${minZ - inset} ${maxX - minX + inset * 2} ${maxZ - minZ + inset * 2}`}
      onClick={onPick ? pick : undefined}
      onPointerDown={onPointerDownSvg}
      onPointerMove={onPointerMoveSvg}
      onPointerUp={onPointerUpSvg}
      onPointerCancel={onPointerUpSvg}
      style={interactiveMode ? { touchAction: "none" } : undefined}
      role="img"
      aria-label={t("review")}
    >
      {hasUnderlay && underlayImage && underlayRect && (
        <image
          data-testid="plan-underlay-image"
          href={underlayImage}
          x={underlayRect.x}
          y={underlayRect.y}
          width={underlayRect.w}
          height={underlayRect.h}
          preserveAspectRatio="none"
          opacity={underlayOpacity}
          pointerEvents="none"
        />
      )}
      {fp.rooms.map((room, roomIdx) => {
        const c = roomInterior(room.polygon);
        const fill = hasUnderlay ? (ROOM_OVERLAY_FILL[room.kind] ?? "#fbf7ef") : "#fbf7ef";
        return (
          <g key={room.id}>
            <polygon
              className={revealRooms ? "pi-reveal-room" : undefined}
              style={revealRooms ? { animationDelay: `${roomIdx * 90}ms` } : undefined}
              fill={fill}
              fillOpacity={hasUnderlay ? 0.44 : 1}
              points={room.polygon.map((p) => `${p.x},${p.z}`).join(" ")}
            />
            <text
              x={c.x}
              y={c.z}
              textAnchor="middle"
              fontSize={fontSize}
              fontWeight={hasUnderlay ? 600 : 500}
              fill={hasUnderlay ? "#0f172a" : "#5e594f"}
              paintOrder={hasUnderlay ? "stroke" : undefined}
              stroke={hasUnderlay ? "rgba(255,255,255,0.88)" : undefined}
              strokeWidth={hasUnderlay ? fontSize * 0.24 : undefined}
              pointerEvents="none"
            >
              {room.name[lang]}
            </text>
            {showDimensions && (
              <text
                x={c.x}
                y={c.z + fontSize * 1.15}
                textAnchor="middle"
                fontSize={fontSize * 0.78}
                fill={hasUnderlay ? "#1e293b" : "#8c8578"}
                paintOrder={hasUnderlay ? "stroke" : undefined}
                stroke={hasUnderlay ? "rgba(255,255,255,0.85)" : undefined}
                strokeWidth={hasUnderlay ? fontSize * 0.18 : undefined}
                pointerEvents="none"
              >
                {fmtArea(room.area, units)}
              </text>
            )}
          </g>
        );
      })}
      {walls.map(({ a, b }, i) => {
        const cls = classifyFloorplanWall(fp, { a, b }, { market: fp.market });
        const isSpecial = cls.kind === "shelter" || cls.kind === "counterweight";
        if (hasUnderlay) {
          return (
            <line
              key={i}
              className={revealRooms ? "pi-reveal-wall" : undefined}
              style={revealRooms ? { animationDelay: `${110 + Math.min(i, 12) * 32}ms` } : undefined}
              x1={a.x}
              y1={a.z}
              x2={b.x}
              y2={b.z}
              stroke={cls.isLoadBearing ? "#0f172a" : "#1d4ed8"}
              strokeWidth={cls.isLoadBearing ? 4.4 : 2.6}
              vectorEffect="non-scaling-stroke"
              strokeLinecap="round"
            />
          );
        }
        return (
          <g
            key={i}
            className={revealRooms ? "pi-reveal-wall" : undefined}
            style={revealRooms ? { animationDelay: `${110 + Math.min(i, 12) * 32}ms` } : undefined}
          >
            {cls.isLoadBearing ? (
              <>
                {isSpecial && (
                  <line
                    x1={a.x}
                    y1={a.z}
                    x2={b.x}
                    y2={b.z}
                    stroke="#dc2626"
                    strokeWidth={6.4}
                    vectorEffect="non-scaling-stroke"
                    strokeLinecap="square"
                  />
                )}
                <line
                  x1={a.x}
                  y1={a.z}
                  x2={b.x}
                  y2={b.z}
                  stroke="#0f172a"
                  strokeWidth={4.8}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="square"
                />
              </>
            ) : (
              <>
                <line
                  x1={a.x}
                  y1={a.z}
                  x2={b.x}
                  y2={b.z}
                  stroke="#334155"
                  strokeWidth={3.6}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="butt"
                />
                <line
                  x1={a.x}
                  y1={a.z}
                  x2={b.x}
                  y2={b.z}
                  stroke="#ffffff"
                  strokeWidth={1.8}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="butt"
                />
              </>
            )}
          </g>
        );
      })}
      {fp.doors.map((d) => <circle key={d.id} cx={d.x} cy={d.z} r={span * 0.013} fill="#7a8d6d"><title>{t("door")}</title></circle>)}
      {getEffectiveWallClues(fp).filter((c) => c.reason === "shelter" || c.reason === "counterweight" || c.reason === "label").map(({ a, b, reason }, i) => (
        <line
          key={`clue-${i}`}
          x1={a.x}
          y1={a.z}
          x2={b.x}
          y2={b.z}
          stroke={reason === "shelter" || reason === "counterweight" ? "#dc2626" : "#0f172a"}
          strokeWidth={reason === "shelter" || reason === "counterweight" ? 2.2 : 1.5}
          strokeDasharray={reason === "label" ? "4 3" : undefined}
          vectorEffect="non-scaling-stroke"
        >
          <title>{t(reason === "label" ? "clueLabel" : "clueThickness")}</title>
        </line>
      ))}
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
          const isBearing = wall?.role === "structural" || wall?.role === "exterior";
          const fill = isSel ? "#2563EB" : isBearing ? "#0F172A" : "#FFFFFF";
          return (
            <polygon
              key={m.wallId}
              points={m.outline.map((p) => `${p.x},${p.z}`).join(" ")}
              fill={fill}
              stroke={isSel ? "#1D4ED8" : isBearing ? "#0F172A" : "#334155"}
              strokeWidth={isSel ? 2 : isBearing ? 0.9 : 1.3}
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
  onCreateNow,
  onBeforeRecognize,
  mode = "studio",
  units = "metric",
  initialFile = null,
}: {
  lang: Lang;
  onClose: () => void;
  onSave: (plan: ImportedFloorplan, sourceImageDataUrl?: string) => Promise<boolean>;
  /** Optional 1-step handler (used on /homes/new single-floor upload) to create home & jump straight to 3D Studio. */
  onCreateNow?: (plan: ImportedFloorplan, fileName: string, sourceImageDataUrl?: string) => Promise<boolean>;
  /** Optional pre-recognize guard (returns false if caller intercepted with contextual AuthModal). */
  onBeforeRecognize?: () => boolean;
  /** "onboarding" simplifies /homes/new review (hides premature DXF/PDF export & drops mandatory checkbox when confidence is high). */
  mode?: "onboarding" | "studio";
  units?: Units;
  initialFile?: File | null;
}) {
  const isOnboarding = mode === "onboarding";
  const t = translate(lang);
  const fileInputId = useId();
  const widthInputId = useId();
  const areaInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [plan, setPlan] = useState<ImportedFloorplan | null>(null);
  const [fileName, setFileName] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState("");
  const [imageDims, setImageDims] = useState<{ w: number; h: number } | null>(null);
  const [areaInput, setAreaInput] = useState("");
  const [widthInput, setWidthInput] = useState("");
  const [autoWidthUsedM, setAutoWidthUsedM] = useState<number | null>(null);
  const [sourceImage, setSourceImage] = useState("");
  const [underlayDataUrl, setUnderlayDataUrl] = useState("");
  const [dragOver, setDragOver] = useState(false);
  useEffect(() => () => { if (sourceImage && sourceImage.startsWith("blob:")) URL.revokeObjectURL(sourceImage); }, [sourceImage]);
  useEffect(() => () => { if (selectedPreviewUrl && selectedPreviewUrl.startsWith("blob:")) URL.revokeObjectURL(selectedPreviewUrl); }, [selectedPreviewUrl]);

  const [busy, setBusy] = useState(false);
  const { handleAuthRequired } = useAuth();
  const [confirmed, setConfirmed] = useState(false);
  const [editDoors, setEditDoors] = useState(false);
  const [showDims, setShowDims] = useState(true);
  const [edit2dMode, setEdit2dMode] = useState(false);
  const [showOverlay, setShowOverlay] = useState(true);
  const [overlayOpacity, setOverlayOpacity] = useState(0.45);
  const [includeOutdoor, setIncludeOutdoor] = useState(false);
  const [savedOutdoor, setSavedOutdoor] = useState<{ zones: ExcludedOutdoorZone[]; doors: Pt[] } | null>(null);
  const [drawRoomMode, setDrawRoomMode] = useState(false);
  const [drawRoomKind, setDrawRoomKind] = useState<Room["kind"]>("bedroom");
  const [dragEdgeMode, setDragEdgeMode] = useState(false);
  const [drawDraft, setDrawDraft] = useState<{ start: Pt; end: Pt } | null>(null);
  const [edgeDrag, setEdgeDrag] = useState<{
    roomId: string;
    axis: "x" | "z";
    origVal: number;
    curVal: number;
    edgeMin: number;
    edgeMax: number;
  } | null>(null);
  const [error, setError] = useState("");
  const [revealScan, setRevealScan] = useState(false);

  useEffect(() => {
    if (!plan) {
      setRevealScan(false);
      return;
    }
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setRevealScan(false);
      return;
    }
    setRevealScan(true);
    const timer = setTimeout(() => setRevealScan(false), 1150);
    return () => clearTimeout(timer);
  }, [plan]);

  // PDF multi-page + interactive takeoff state
  const pdfHandleRef = useRef<BrowserPdfHandle | null>(null);
  const [pdfThumbs, setPdfThumbs] = useState<Array<{ pageNumber: number; url: string; scaleLabel?: string }>>([]);
  type ActiveSheetState = Omit<RenderedPdfPage, "uploadFormat"> & {
    sourceFormat: "pdf" | RasterPlanFormat;
    uploadFormat: RasterPlanFormat;
  };
  const [activeSheet, setActiveSheet] = useState<ActiveSheetState | null>(null);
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
    setUnderlayDataUrl("");
    setSelectedPreviewUrl("");
    setImageDims(null);
    setAutoWidthUsedM(null);
    setError("");
    setConfirmed(false);
    setEditDoors(false);
    setEdit2dMode(false);
    setShowOverlay(true);
    setOverlayOpacity(0.45);
    setIncludeOutdoor(false);
    setSavedOutdoor(null);
    setDrawRoomMode(false);
    setDragEdgeMode(false);
    setDrawDraft(null);
    setEdgeDrag(null);
    setActiveSheet(null);
    setPdfThumbs([]);
    setPickPts([]);
    setCalibration(null);
    setProvenance(null);
    setCapturedRooms([]);
    void pdfHandleRef.current?.destroy();
    pdfHandleRef.current = null;
  }

  function clearSelection() {
    resetAll();
    setSelectedFile(null);
    setFileName("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function selectPdfPage(
    handle: BrowserPdfHandle,
    pageNumber: number,
    opts?: { autoRecognize?: boolean },
  ) {
    setBusy(true);
    setError("");
    try {
      const rendered = await handle.renderPage(pageNumber);
      const sheet: ActiveSheetState = {
        ...rendered,
        sourceFormat: "pdf",
        uploadFormat: rendered.uploadFormat ?? "jpg",
      };
      setActiveSheet(sheet);
      setPickPts([]);
      setCapturedRooms([]);
      let nextCal: ScaleCalibration | null = null;
      let nextProv: ScaleProvenance | null = null;
      if (rendered.detectedScale) {
        nextCal = calibrateFromRatio(rendered.detectedScale.ratio, rendered.dpi, {
          labelText: rendered.detectedScale.label,
          pageNumber,
        });
        nextProv = createProvenance(nextCal, "pdf", { sourceName: fileName, pageNumber });
        setCalibration(nextCal);
        setProvenance(nextProv);
        setTakeoffStep("capture");
      } else {
        setCalibration(null);
        setProvenance(null);
        setTakeoffStep("calibrate");
      }
      if (opts?.autoRecognize !== false) {
        await autoRecognizeSheet(sheet, { calibration: nextCal, provenance: nextProv });
      }
    } catch (e) {
      const msg = (e as Error)?.message || "unknown error";
      setError(t("pdfLoadError").replace("%s", msg));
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
      if (fileInputRef.current) fileInputRef.current.value = "";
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
        await selectPdfPage(handle, 1, { autoRecognize: true });
      } else {
        const thumbs: Array<{ pageNumber: number; url: string; scaleLabel?: string }> = [];
        for (const p of handle.info.pages.slice(0, 12)) {
          const url = await handle.renderThumbnail(p.pageNumber, 160);
          thumbs.push({ pageNumber: p.pageNumber, url, scaleLabel: p.detectedScale?.label });
        }
        setPdfThumbs(thumbs);
      }
    } catch (e) {
      const msg = (e as Error)?.message || "unknown error";
      setError(t("pdfLoadError").replace("%s", msg));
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

  async function runRecognitionRequest(
    file: File,
    opts?: { rawWidth?: string; rawArea?: string; forceRefresh?: boolean; engine?: "auto" | "cv" },
  ) {
    const detected = detectFloorplanFormat(file);
    if (!detected) {
      setError(t("unsupportedFile"));
      return;
    }
    if (detected === "pdf") {
      await handleFileSelect(file);
      return;
    }
    if (onBeforeRecognize && !onBeforeRecognize()) {
      return;
    }
    setBusy(true);
    setError("");
    let preparedPreviewUrl = "";
    try {
      let uploadBlob: Blob = file;
      let uploadFormat: string = detected;
      let preparedW = 0;
      let preparedH = 0;
      let persistedUnderlay = "";
      if (isRasterPlanFormat(detected)) {
        const prepared = await prepareRasterPlanUpload(file);
        uploadBlob = prepared.blob;
        uploadFormat = prepared.format;
        preparedPreviewUrl = prepared.previewUrl;
        preparedW = prepared.width;
        preparedH = prepared.height;
        persistedUnderlay = await prepareImageDataUrl(file, {
          maxDim: 1280,
          maxBytes: 340 * 1024,
          preferMime: "image/jpeg",
        }).catch(() => "");
      }
      const query = new URLSearchParams({ format: uploadFormat });
      const rawWidth = String(opts?.rawWidth ?? widthInput ?? "").trim();
      const rawArea = String(opts?.rawArea ?? areaInput ?? "").trim();
      // 优先使用显式宽度（米/英尺）；其次使用房屋大致面积；均留空时仅传非权威估算宽度 estimatedWidth，避免覆盖图面印刷面积校准！
      if (rawWidth) {
        const num = Number(rawWidth);
        query.set("width", units === "imperial" ? String(Math.round(metresFromBig(num, "imperial") * 1000) / 1000) : rawWidth);
        setAutoWidthUsedM(null);
      } else if (rawArea) {
        const areaNum = Number(rawArea);
        const areaM2 = units === "imperial" ? Math.round((areaNum / 10.7639) * 10) / 10 : areaNum;
        if (Number.isFinite(areaM2) && areaM2 >= 10 && areaM2 <= 1500) {
          query.set("area", String(areaM2));
        }
        setAutoWidthUsedM(null);
      } else if (isRasterPlanFormat(detected)) {
        const aspect = preparedW > 0 && preparedH > 0 ? preparedW / preparedH : 1.35;
        const estimatedM = Math.min(18, Math.max(8, Math.round(aspect * 8.5 * 2) / 2));
        query.set("estimatedWidth", String(estimatedM));
        query.set("autoScale", "1");
        setAutoWidthUsedM(estimatedM);
      } else {
        setAutoWidthUsedM(null);
      }
      if (opts?.forceRefresh) query.set("forceRefresh", "1");
      if (opts?.engine === "cv") query.set("engine", "cv");
      const res = await fetch(`/api/floorplan/import?${query}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: uploadBlob });
      const body = await res.json().catch(() => ({}));
      if (
        handleAuthRequired(res, body, {
          actionLabel: t("recognize"),
          intent: "create_home",
          nextPath: "/homes/new?resume=1&upload=1",
          onAuthed: () => {
            void runRecognitionRequest(file, opts);
          },
        })
      ) {
        if (preparedPreviewUrl) URL.revokeObjectURL(preparedPreviewUrl);
        return;
      }
      if (!res.ok) throw new Error(body.error);
      const imported = body as ImportedFloorplan;
      const needsReviewConfirm = Boolean(
        imported.recognition &&
          (imported.recognition.confidence !== "high" || (imported.recognition.issues?.length ?? 0) > 0),
      );
      setPlan(imported);
      setIncludeOutdoor(false);
      setSavedOutdoor(
        imported.recognition?.excludedOutdoor?.length
          ? {
              zones: imported.recognition.excludedOutdoor,
              doors: imported.recognition.excludedOutdoorDoors ?? [],
            }
          : null,
      );
      setSourceImage(isRasterPlanFormat(detected) ? preparedPreviewUrl : "");
      setUnderlayDataUrl(isRasterPlanFormat(detected) ? persistedUnderlay : "");
      if (needsReviewConfirm) {
        setShowOverlay(true);
        setOverlayOpacity((prev) => Math.max(prev, 0.5));
      }
      setConfirmed(Boolean(onCreateNow) && !needsReviewConfirm);
    } catch (e) {
      if (preparedPreviewUrl) URL.revokeObjectURL(preparedPreviewUrl);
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
    await runRecognitionRequest(file, {
      rawWidth: String(data.get("width") ?? widthInput ?? ""),
      rawArea: String(data.get("area") ?? areaInput ?? ""),
    });
  }

  async function reRecognizeCurrent(opts: { forceRefresh?: boolean; engine?: "auto" | "cv" }) {
    if (!selectedFile || busy) return;
    await runRecognitionRequest(selectedFile, {
      rawWidth: widthInput,
      rawArea: areaInput,
      ...opts,
    });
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

  async function autoRecognizeSheet(
    sheet: ActiveSheetState,
    opts?: {
      calibration?: ScaleCalibration | null;
      provenance?: ScaleProvenance | null;
      forceRefresh?: boolean;
      engine?: "auto" | "cv";
    },
  ) {
    if (!sheet.pngBlob) {
      setError(t("pdfLoadError").replace("%s", "image export unavailable"));
      return;
    }
    if (onBeforeRecognize && !onBeforeRecognize()) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const activeCal = opts?.calibration !== undefined ? opts.calibration : calibration;
      const activeProv = opts?.provenance !== undefined ? opts.provenance : provenance;
      const { query, estimatedWidthM } = buildSheetRecognitionQuery({
        uploadFormat: sheet.uploadFormat,
        width: sheet.width,
        height: sheet.height,
        units,
        rawWidth: widthInput,
        rawArea: areaInput,
        calibration: activeCal,
      });
      if (opts?.forceRefresh) query.set("forceRefresh", "1");
      if (opts?.engine === "cv") query.set("engine", "cv");
      setAutoWidthUsedM(estimatedWidthM);
      const res = await fetch(`/api/floorplan/import?${query}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: sheet.pngBlob,
      });
      const body = await res.json().catch(() => ({}));
      if (
        handleAuthRequired(res, body, {
          actionLabel: t("autoRecognizePage"),
          intent: "create_home",
          nextPath: "/homes/new?resume=1&upload=1",
          onAuthed: () => {
            void autoRecognizeSheet(sheet, opts);
          },
        })
      ) {
        return;
      }
      if (!res.ok) throw new Error(body.error);
      const fallbackWidthM = estimatedWidthM ?? 11.5;
      const fallbackCal =
        activeCal ??
        calibrateFromPageWidth(sheet.width, fallbackWidthM, { pageNumber: sheet.pageNumber, dpi: sheet.dpi });
      const normalized = validateImportedPlan({
        ...body,
        format: sheet.sourceFormat,
        scaleProvenance:
          activeProv ?? createProvenance(fallbackCal, sheet.sourceFormat, { sourceName: fileName, pageNumber: sheet.pageNumber }),
      });
      const needsReviewConfirm = Boolean(
        normalized.recognition &&
          (normalized.recognition.confidence !== "high" || (normalized.recognition.issues?.length ?? 0) > 0),
      );
      setPlan(normalized);
      setIncludeOutdoor(false);
      setSavedOutdoor(
        normalized.recognition?.excludedOutdoor?.length
          ? {
              zones: normalized.recognition.excludedOutdoor,
              doors: normalized.recognition.excludedOutdoorDoors ?? [],
            }
          : null,
      );
      setSourceImage(sheet.dataUrl);
      setUnderlayDataUrl(sheet.dataUrl);
      if (needsReviewConfirm) {
        setShowOverlay(true);
        setOverlayOpacity((prev) => Math.max(prev, 0.5));
      }
      setConfirmed(Boolean(onCreateNow) && !needsReviewConfirm);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function autoRecognizeActiveSheet() {
    if (!activeSheet) return;
    await autoRecognizeSheet(activeSheet);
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
      setIncludeOutdoor(false);
      setSavedOutdoor(null);
      setSourceImage(activeSheet.dataUrl);
      setUnderlayDataUrl(activeSheet.dataUrl);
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

  // Pixel-aligned underlay bounds computed from recognition.sourceCrop so the original image sits directly beneath vector walls
  const underlayRect = useMemo(() => {
    if (!sourceImage || !plan) return null;
    const { minX, minZ, maxX, maxZ } = plan.bounds;
    const w = Math.max(0.5, maxX - minX);
    const h = Math.max(0.5, maxZ - minZ);
    const crop = plan.recognition?.sourceCrop;
    if (crop && crop.w > 0.05 && crop.h > 0.05) {
      const imgW = w / crop.w;
      const imgH = h / crop.h;
      return { x: minX - crop.x * imgW, y: minZ - crop.y * imgH, w: imgW, h: imgH };
    }
    return { x: minX, y: minZ, w, h };
  }, [sourceImage, plan]);

  const wallAnchors = useMemo(() => {
    if (!plan) return { xs: [] as number[], zs: [] as number[] };
    const xs: number[] = [];
    const zs: number[] = [];
    for (const r of plan.rooms) {
      for (const p of r.polygon) {
        xs.push(p.x);
        zs.push(p.z);
      }
    }
    return { xs, zs };
  }, [plan]);

  function snapWorldValue(val: number, anchors: number[], step = 0.05, magnet = 0.16): number {
    let best = val;
    let bestD = magnet;
    for (const a of anchors) {
      const d = Math.abs(val - a);
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    }
    if (bestD < magnet) return Math.round(best * 1000) / 1000;
    return Math.round(val / step) * step;
  }

  function svgPointerToWorld(event: PointerEvent<SVGSVGElement>): Pt | null {
    const ctm = event.currentTarget.getScreenCTM();
    if (!ctm) return null;
    const loc = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
    return { x: Math.round(loc.x * 1000) / 1000, z: Math.round(loc.y * 1000) / 1000 };
  }

  function commitEditedPlan(
    nextRooms: Array<{ kind: Room["kind"]; label?: string; polygon: Pt[] }>,
    nextDoors?: Pt[],
  ): boolean {
    if (!plan) return false;
    try {
      const prelim = validateImportedPlan({
        format: plan.format,
        rooms: nextRooms,
        doors: nextDoors ?? plan.doors.map((d) => ({ x: d.x, z: d.z })),
        wallClues: plan.wallClues,
        scaleProvenance: plan.scaleProvenance,
        recognition: plan.recognition,
      });
      const nextCrop = remapSourceCropForBounds(plan.bounds, plan.recognition?.sourceCrop, prelim.bounds);
      const gapTol = prelim.recognition?.engine === "cv_enhanced" || prelim.recognition?.engine === "cv_vlm_hybrid" ? 0.45 : 0.14;
      const quality = evaluateFloorplanQuality(prelim.rooms, prelim.bounds, {
        adjacencyGapTolM: gapTol,
        minSharedEdgeM: 0.3,
      });
      const validated: ImportedFloorplan = prelim.recognition
        ? {
            ...prelim,
            recognition: {
              ...prelim.recognition,
              confidence: quality.confidence,
              connectedComponents: quality.connectedComponents,
              isolatedRoomIds: quality.isolatedRoomIds.length ? quality.isolatedRoomIds : undefined,
              bboxFillRatio: quality.bboxFillRatio,
              issues: quality.issues.length ? quality.issues : undefined,
              ...(nextCrop ? { sourceCrop: nextCrop } : {}),
            },
          }
        : prelim;
      const stillHasIssues = quality.confidence !== "high" || quality.issues.length > 0;
      setPlan(validated);
      setError("");
      setConfirmed(Boolean(onCreateNow) && !stillHasIssues);
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/overlap/i.test(msg) ? t("overlapHint") : msg);
      return false;
    }
  }

  function toggleIncludeOutdoor(next: boolean) {
    if (!plan || !savedOutdoor?.zones.length) return;
    try {
      const updated = applyIncludeOutdoor(plan, next, savedOutdoor);
      const hasAlerts = Boolean(
        updated.recognition &&
          (updated.recognition.confidence !== "high" || (updated.recognition.issues?.length ?? 0) > 0),
      );
      setPlan(updated);
      setIncludeOutdoor(next);
      setError("");
      setConfirmed(Boolean(onCreateNow) && !hasAlerts);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/overlap/i.test(msg) ? t("overlapHint") : msg);
    }
  }

  const excludedOutdoorZones = savedOutdoor?.zones ?? plan?.recognition?.excludedOutdoor ?? [];
  const outdoorSummary = useMemo(() => {
    if (!excludedOutdoorZones.length) return "";
    const sep = lang === "en" ? ", " : "、";
    return excludedOutdoorZones
      .map((z) => {
        const zoneName = z.room.name[lang] || z.name;
        const areaText =
          units === "metric" && lang !== "en"
            ? `${Math.round(z.area * 10) / 10}㎡`
            : fmtArea(z.area, units);
        return lang === "en" ? `${zoneName} (${areaText})` : `${zoneName}（${areaText}）`;
      })
      .join(sep);
  }, [excludedOutdoorZones, lang, units]);

  function handleCanvasPointerDown(event: PointerEvent<SVGSVGElement>) {
    if (!plan || busy) return;
    if (drawRoomMode) {
      const pt = svgPointerToWorld(event);
      if (!pt) return;
      const snapped: Pt = {
        x: snapWorldValue(pt.x, wallAnchors.xs, 0.1, 0.18),
        z: snapWorldValue(pt.z, wallAnchors.zs, 0.1, 0.18),
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrawDraft({ start: snapped, end: snapped });
      setError("");
    }
  }

  function handleCanvasPointerMove(event: PointerEvent<SVGSVGElement>) {
    if (!plan || busy) return;
    if (drawRoomMode && drawDraft) {
      const pt = svgPointerToWorld(event);
      if (!pt) return;
      const snapped: Pt = {
        x: snapWorldValue(pt.x, wallAnchors.xs, 0.1, 0.18),
        z: snapWorldValue(pt.z, wallAnchors.zs, 0.1, 0.18),
      };
      setDrawDraft({ ...drawDraft, end: snapped });
      return;
    }
    if (dragEdgeMode && edgeDrag) {
      const pt = svgPointerToWorld(event);
      if (!pt) return;
      const raw = edgeDrag.axis === "x" ? pt.x : pt.z;
      const otherAnchors = (edgeDrag.axis === "x" ? wallAnchors.xs : wallAnchors.zs).filter(
        (v) => Math.abs(v - edgeDrag.origVal) > 0.08,
      );
      const curVal = snapWorldValue(raw, otherAnchors, 0.05, 0.16);
      setEdgeDrag({ ...edgeDrag, curVal });
    }
  }

  function handleCanvasPointerUp(event: PointerEvent<SVGSVGElement>) {
    if (!plan || busy) return;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drawRoomMode && drawDraft) {
      const x1 = Math.min(drawDraft.start.x, drawDraft.end.x);
      const x2 = Math.max(drawDraft.start.x, drawDraft.end.x);
      const z1 = Math.min(drawDraft.start.z, drawDraft.end.z);
      const z2 = Math.max(drawDraft.start.z, drawDraft.end.z);
      setDrawDraft(null);
      if (x2 - x1 >= 0.6 && z2 - z1 >= 0.6 && (x2 - x1) * (z2 - z1) >= 0.5) {
        const nextRooms = [
          ...plan.rooms.map((r) => ({ kind: r.kind, label: r.importLabel, polygon: r.polygon })),
          {
            kind: drawRoomKind,
            polygon: [
              { x: x1, z: z1 },
              { x: x2, z: z1 },
              { x: x2, z: z2 },
              { x: x1, z: z2 },
            ],
          },
        ];
        commitEditedPlan(nextRooms);
      }
      return;
    }
    if (dragEdgeMode && edgeDrag) {
      const { roomId, axis, origVal, curVal, edgeMin, edgeMax } = edgeDrag;
      setEdgeDrag(null);
      if (Math.abs(curVal - origVal) < 0.03) return;
      const coupled = dragRoomEdgeCoupled(plan, roomId, axis, origVal, curVal, edgeMin, edgeMax);
      if (!coupled.ok || !coupled.floorplan) {
        setError(coupled.errorI18n?.[lang] ?? coupled.error ?? t("overlapHint"));
        return;
      }
      commitEditedPlan(
        coupled.floorplan.rooms.map((r) => ({ kind: r.kind, label: r.importLabel, polygon: r.polygon })),
        coupled.floorplan.doors.map((d) => ({ x: d.x, z: d.z })),
      );
    }
  }

  function removePlanRoom(roomId: string) {
    if (!plan || plan.rooms.length <= 1) return;
    const remaining = plan.rooms
      .filter((r) => r.id !== roomId)
      .map((r) => ({ kind: r.kind, label: r.importLabel, polygon: r.polygon }));
    commitEditedPlan(remaining);
  }

  const mergeableAdjacentPairs = useMemo(() => {
    if (!plan || plan.rooms.length < 2) return [];
    const seen = new Set<string>();
    const out: Array<{ wallId: string; label: string }> = [];
    for (const w of extractEditableWalls(plan)) {
      if (w.roomIds.length !== 2) continue;
      const key = [...w.roomIds].sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      const rA = plan.rooms.find((r) => r.id === w.roomIds[0]);
      const rB = plan.rooms.find((r) => r.id === w.roomIds[1]);
      if (!rA || !rB) continue;
      out.push({ wallId: w.id, label: `${rA.name[lang]} + ${rB.name[lang]}` });
      if (out.length >= 6) break;
    }
    return out;
  }, [plan, lang]);

  function mergeAdjacentRooms(wallId: string) {
    if (!plan || busy) return;
    const merged = mergeRoomsAcrossWall(plan, wallId, { correctionMode: true });
    if (!merged.ok || !merged.floorplan) {
      setError(merged.errorI18n?.[lang] ?? merged.error ?? t("overlapHint"));
      return;
    }
    commitEditedPlan(
      merged.floorplan.rooms.map((r) => ({ kind: r.kind, label: r.importLabel, polygon: r.polygon })),
      merged.floorplan.doors.map((d) => ({ x: d.x, z: d.z })),
    );
  }

  function renameRoom(roomId: string, nextLabel: string) {
    if (!plan) return;
    const cleaned = nextLabel.slice(0, 50);
    const nextRooms = plan.rooms.map((r) =>
      r.id === roomId
        ? {
            ...r,
            importLabel: cleaned.trim() || undefined,
            name: cleaned.trim()
              ? { en: cleaned, "zh-Hans": cleaned, "zh-Hant": cleaned, ja: cleaned }
              : r.name,
          }
        : r,
    );
    const quality = plan.recognition
      ? evaluateFloorplanQuality(nextRooms, plan.bounds, {
          adjacencyGapTolM:
            plan.recognition.engine === "cv_enhanced" || plan.recognition.engine === "cv_vlm_hybrid" ? 0.45 : 0.14,
          minSharedEdgeM: 0.3,
          orphanWallCluesCount: plan.recognition.orphanWallCluesCount,
        })
      : null;
    setPlan({
      ...plan,
      rooms: nextRooms,
      ...(plan.recognition && quality
        ? {
            recognition: {
              ...plan.recognition,
              confidence: quality.confidence,
              issues: quality.issues.length ? quality.issues : undefined,
            },
          }
        : {}),
    });
  }

  function changeRoomKind(roomId: string, kind: Room["kind"]) {
    if (!plan) return;
    const nextRooms = plan.rooms.map((r, idx) => {
      if (r.id !== roomId) return r;
      if (r.importLabel) return { ...r, kind };
      const base = copy[kind];
      return {
        ...r,
        kind,
        name: {
          en: `${base[0]} ${idx + 1}`,
          "zh-Hant": `${base[1]} ${idx + 1}`,
          ja: `${base[2]} ${idx + 1}`,
          "zh-Hans": `${base[3]} ${idx + 1}`,
        },
      };
    });
    const quality = plan.recognition
      ? evaluateFloorplanQuality(nextRooms, plan.bounds, {
          adjacencyGapTolM:
            plan.recognition.engine === "cv_enhanced" || plan.recognition.engine === "cv_vlm_hybrid" ? 0.45 : 0.14,
          minSharedEdgeM: 0.3,
          orphanWallCluesCount: plan.recognition.orphanWallCluesCount,
        })
      : null;
    setPlan({
      ...plan,
      rooms: nextRooms,
      ...(plan.recognition && quality
        ? {
            recognition: {
              ...plan.recognition,
              confidence: quality.confidence,
              issues: quality.issues.length ? quality.issues : undefined,
            },
          }
        : {}),
    });
  }

  const lastCheck = provenance?.checks[provenance.checks.length - 1];
  const isUploadStage = !plan && !activeSheet && pdfThumbs.length === 0;
  const currentStep = isUploadStage ? 1 : plan && (confirmed || isOnboarding) ? 3 : 2;

  const stepper = (
    <nav className="pi-stepper" aria-label={t("upload")}>
      {([
        [1, t("step1Upload")],
        [2, t("step2Review")],
        [3, t("step3Generate")],
      ] as const).map(([stepNum, label], idx) => {
        const state = stepNum < currentStep ? "done" : stepNum === currentStep ? "active" : "upcoming";
        return (
          <div key={stepNum} className="pi-step-group">
            {idx > 0 && <span className={`pi-step-connector${stepNum <= currentStep ? " filled" : ""}`} aria-hidden="true" />}
            <span className={`pi-step-pill ${state}`} aria-current={state === "active" ? "step" : undefined}>
              <span className="pi-step-dot" aria-hidden="true">
                {state === "done" ? (
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
                  </svg>
                ) : (
                  stepNum
                )}
              </span>
              <span className="pi-step-label">{label}</span>
            </span>
          </div>
        );
      })}
    </nav>
  );

  return (
    <Modal
      title={t("upload")}
      subtitle={t("uploadSubtitle")}
      wide={!isUploadStage}
      headerExtra={stepper}
      onClose={busy ? () => {} : onClose}
      closeLabel={t("close")}
      disableBackdropClose={busy}
    >
      {isUploadStage ? (
        <form
          className={`plan-upload pi-form${dragOver ? " over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); if (!busy) setDragOver(true); }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (busy) return;
            void handleFileSelect(e.dataTransfer.files?.[0] ?? null);
          }}
          onSubmit={(e) => { e.preventDefault(); void recognize(e.currentTarget); }}
        >
          <div className="pi-body">
            <input
              ref={fileInputRef}
              id={fileInputId}
              className="pi-file-input-sr"
              name="plan"
              type="file"
              accept={FLOORPLAN_UPLOAD_ACCEPT}
              required={!selectedFile}
              disabled={busy}
              onChange={(e) => void handleFileSelect(e.target.files?.[0] ?? null)}
            />

            {!selectedFile ? (
              <label htmlFor={fileInputId} className={`pi-dropzone${dragOver ? " over" : ""}`}>
                <span className="pi-drop-badge" aria-hidden="true">
                  <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                    <rect x="3" y="5" width="22" height="18" rx="4" fill="#EFF6FF" stroke="#0066FF" strokeWidth="1.6" />
                    <path d="M3 12h7v11" stroke="#93C5FD" strokeWidth="1.5" />
                    <path d="M14 19V11.5" stroke="#0066FF" strokeWidth="2" strokeLinecap="round" />
                    <path d="m10.5 14.5 3.5-3.5 3.5 3.5" stroke="#0066FF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <div className="pi-drop-copy">
                  <span className="pi-drop-title">
                    <span className="pi-drop-lead">{t("dropCtaLead")}</span>
                    <span>{t("dropCtaTail")}</span>
                  </span>
                </div>
                <div className="pi-format-pills" aria-label={t("file")}>
                  <span className="pi-format-pill">
                    <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
                      <circle cx="7" cy="8" r="1.3" fill="currentColor" stroke="none" />
                      <path d="m4.5 14 3.5-3.5 2.5 2.5 2-2 3 3" />
                    </svg>
                    {t("badgeImages")}
                  </span>
                  <span className="pi-format-pill">
                    <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 2.5h6.5L15.5 6.5V17a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1Z" />
                      <path d="M11 2.5V7h4.5" />
                    </svg>
                    {t("badgePdf")}
                  </span>
                  <span className="pi-format-pill">
                    <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="3" width="14" height="14" rx="2" />
                      <path d="M3 10h6v7M11 3v5h6" />
                    </svg>
                    {t("badgeCad")}
                  </span>
                </div>
              </label>
            ) : (
              <div className={`pi-preview-card${dragOver ? " over" : ""}${busy ? " is-scanning" : ""}`} data-testid="plan-upload-preview">
                <div className="pi-preview-thumb">
                  {selectedPreviewUrl ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        className="pi-preview-img"
                        src={selectedPreviewUrl}
                        alt={fileName || t("original")}
                        onLoad={(e) => setImageDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                      />
                    </>
                  ) : (
                    <div className="pi-doc-thumb" aria-hidden="true">
                      <svg width="34" height="34" viewBox="0 0 32 32" fill="none">
                        <path d="M7 4h11l7 7v17a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.8" />
                        <path d="M18 4v7h7" stroke="#2563EB" strokeWidth="1.8" strokeLinejoin="round" />
                        <path d="M10 17h12M10 22h8" stroke="#60A5FA" strokeWidth="1.8" strokeLinecap="round" />
                      </svg>
                      <span className="pi-doc-ext">{(format ?? "FILE").toUpperCase()}</span>
                    </div>
                  )}
                  {busy && <div className="pi-scan-line" aria-hidden="true" />}
                </div>
                <div className="pi-preview-meta">
                  <div className="pi-preview-badges">
                    <span className="pi-ready-pill">
                      <i className="pi-ready-dot" aria-hidden="true" />
                      {t("readyBadge")}
                    </span>
                    {format && <span className="pi-ext-pill">{format.toUpperCase()}</span>}
                    <span className="pi-size-pill">{formatBytes(selectedFile.size)}</span>
                    {imageDims && <span className="pi-size-pill">{imageDims.w}×{imageDims.h}</span>}
                  </div>
                  <div className="pi-file-name" title={fileName}>{fileName}</div>
                  <p className="pi-file-hint">{isRaster ? t("rasterReadyHint") : t("cadReadyHint")}</p>
                  <div className="pi-file-actions">
                    <button type="button" className="pi-mini-btn" disabled={busy} onClick={() => fileInputRef.current?.click()}>
                      {t("changeFile")}
                    </button>
                    <button type="button" className="pi-mini-btn ghost" disabled={busy} onClick={clearSelection}>
                      {t("clearFile")}
                    </button>
                    {isRaster && selectedFile && (
                      <button type="button" className="pi-mini-btn accent" disabled={busy} onClick={() => void openRasterInteractive()}>
                        {t("openInteractive")}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {format !== "pdf" && (
              <div className="pi-scale-card">
                <div className="pi-scale-head">
                  <label htmlFor={areaInputId} className="pi-scale-label">
                    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="3" width="14" height="14" rx="2" />
                      <path d="M3 10h14M10 3v14" />
                    </svg>
                    <span>{t("areaLabel")}</span>
                  </label>
                  <span className="pi-optional-tag">{t("areaOptionalTag")}</span>
                </div>
                <div className="pi-scale-dual-row">
                  <div className="pi-width-input-wrap">
                    <input
                      id={areaInputId}
                      name="area"
                      type="number"
                      min={units === "imperial" ? 110 : 10}
                      max={units === "imperial" ? 16000 : 1500}
                      step="any"
                      value={areaInput}
                      data-testid="plan-import-area-input"
                      onChange={(e) => {
                        setAreaInput(e.target.value);
                        if (e.target.value.trim()) setWidthInput("");
                      }}
                      placeholder={t(units === "imperial" ? "areaPhImperial" : "areaPhMetric")}
                      disabled={busy}
                    />
                    <span className="pi-width-unit">{t(units === "imperial" ? "areaUnitImperial" : "areaUnitMetric")}</span>
                  </div>
                  <div className="pi-width-input-wrap pi-width-secondary">
                    <input
                      id={widthInputId}
                      name="width"
                      type="number"
                      min={units === "imperial" ? 3 : 1}
                      max={units === "imperial" ? 200 : 60}
                      step="any"
                      value={widthInput}
                      aria-label={t("widthLabel")}
                      onChange={(e) => {
                        setWidthInput(e.target.value);
                        if (e.target.value.trim()) setAreaInput("");
                      }}
                      placeholder={t("orWidthInline").replace("%s", t(units === "imperial" ? "unitFeet" : "unitMetre"))}
                      disabled={busy}
                    />
                    <span className="pi-width-unit">{t(units === "imperial" ? "unitFeet" : "unitMetre")}</span>
                  </div>
                </div>
                <div className="pi-preset-row" role="group" aria-label={t("areaLabel")}>
                  {[
                    { val: "", label: t("presetAuto") },
                    { val: units === "imperial" ? "810" : "75", label: t("areaPreset75") },
                    { val: units === "imperial" ? "1020" : "95", label: t("areaPreset95") },
                    { val: units === "imperial" ? "1240" : "115", label: t("areaPreset115") },
                    { val: units === "imperial" ? "1510" : "140", label: t("areaPreset140") },
                  ].map((preset) => {
                    const active = areaInput.trim() === preset.val && !widthInput.trim();
                    return (
                      <button
                        key={preset.val || "auto"}
                        type="button"
                        className={`pi-preset-chip${active ? " active" : ""}`}
                        aria-pressed={active}
                        disabled={busy}
                        data-testid={`plan-area-preset-${preset.val || "auto"}`}
                        onClick={() => {
                          setAreaInput(preset.val);
                          setWidthInput("");
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {busy && (
              <div className="pi-scanning-banner" role="status">
                <span className="pi-spinner" aria-hidden="true" />
                <div>
                  <b>{t(format === "pdf" ? "loadingPdf" : "scanningTitle")}</b>
                  <p>{t("scanningSub")}</p>
                </div>
              </div>
            )}

            {error && <p className="pi-error-banner error" role="alert">{error}</p>}
          </div>

          <footer className="pi-footer">
            <span className="pi-footer-tip">
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 2.5 12 7l4.5 2L12 11l-2 4.5L8 11 3.5 9 8 7l2-4.5Z" />
              </svg>
              <span>{t("footerTip")}</span>
            </span>
            <div className="pi-footer-actions">
              <button type="button" className="pi-btn-secondary" disabled={busy} onClick={onClose}>
                {t("cancel")}
              </button>
              {format === "pdf" && selectedFile ? (
                <button
                  type="button"
                  className="pi-btn-primary"
                  disabled={busy}
                  onClick={() => void handleFileSelect(selectedFile)}
                >
                  {busy && <span className="pi-spinner light" aria-hidden="true" />}
                  <span>{t(busy ? "loadingPdf" : "pdfRetryLoad")}</span>
                </button>
              ) : (
                <button type="submit" className="pi-btn-primary" disabled={!selectedFile || busy}>
                  {busy ? (
                    <span className="pi-spinner light" aria-hidden="true" />
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6.5V4.5A1.5 1.5 0 0 1 4.5 3h2M13.5 3h2A1.5 1.5 0 0 1 17 4.5v2M17 13.5v2a1.5 1.5 0 0 1-1.5 1.5h-2M6.5 17h-2A1.5 1.5 0 0 1 3 15.5v-2" />
                      <path d="M6.5 10h7" />
                    </svg>
                  )}
                  <span>{t(busy ? "recognizing" : "recognize")}</span>
                </button>
              )}
            </div>
          </footer>
        </form>
      ) : !plan && !activeSheet && pdfThumbs.length > 0 ? (
        <div className="plan-review pi-stage-wrap">
          <div className="pi-body">
            <div className="pi-stage-head">
              <h3>{t("pickPage").replace("%s", String(pdfHandleRef.current?.info.pageCount ?? pdfThumbs.length))}</h3>
              <button type="button" className="pi-mini-btn" disabled={busy} onClick={clearSelection}>{t("retry")}</button>
            </div>
            <div className="pi-hint-bar">
              <span>{t("pdfPickHint")}</span>
              <label className="plan2d-inline pi-pdf-area-inline">
                <span>{t("areaLabel")}</span>
                <input
                  type="number"
                  min={units === "imperial" ? 110 : 10}
                  max={units === "imperial" ? 16000 : 1500}
                  step="any"
                  value={areaInput}
                  disabled={busy}
                  onChange={(e) => {
                    setAreaInput(e.target.value);
                    if (e.target.value.trim()) setWidthInput("");
                  }}
                  placeholder={units === "imperial" ? "sq ft" : "㎡"}
                  style={{ width: 84 }}
                />
              </label>
            </div>
            <div className="pdf-page-grid">
              {pdfThumbs.map((thumb) => (
                <div key={thumb.pageNumber} className="pdf-page-tile">
                  <button
                    type="button"
                    className="pdf-page-card"
                    data-testid={`pdf-page-ai-${thumb.pageNumber}`}
                    disabled={busy}
                    onClick={() =>
                      pdfHandleRef.current &&
                      void selectPdfPage(pdfHandleRef.current, thumb.pageNumber, { autoRecognize: true })
                    }
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={thumb.url} alt={t("pageNum").replace("%s", String(thumb.pageNumber))} />
                    <span className="pdf-page-num">{t("pageNum").replace("%s", String(thumb.pageNumber))}</span>
                    {thumb.scaleLabel && <small className="pdf-scale-badge">{t("detectedScale").replace("%s", thumb.scaleLabel)}</small>}
                  </button>
                  <button
                    type="button"
                    className="pi-mini-btn ghost pdf-page-manual-btn"
                    data-testid={`pdf-page-manual-${thumb.pageNumber}`}
                    disabled={busy}
                    onClick={() =>
                      pdfHandleRef.current &&
                      void selectPdfPage(pdfHandleRef.current, thumb.pageNumber, { autoRecognize: false })
                    }
                  >
                    {t("pdfManualShort")}
                  </button>
                </div>
              ))}
            </div>
            {busy && (
              <div className="pi-scanning-banner" role="status">
                <span className="pi-spinner" aria-hidden="true" />
                <div>
                  <b>{t("scanningTitle")}</b>
                  <p>{t("scanningSub")}</p>
                </div>
              </div>
            )}
            {error && <p className="pi-error-banner error" role="alert">{error}</p>}
          </div>
          <footer className="pi-footer">
            <span className="pi-footer-tip">{fileName}</span>
            <div className="pi-footer-actions">
              <button type="button" className="pi-btn-secondary" disabled={busy} onClick={clearSelection}>{t("retry")}</button>
            </div>
          </footer>
        </div>
      ) : !plan && activeSheet ? (
        <div className="plan-review pi-stage-wrap">
          <div className="pi-body">
            <div className="pi-stage-head">
              <div className="pi-seg-bar" role="tablist">
                <button type="button" className={`pi-seg-btn${takeoffStep === "calibrate" ? " active" : ""}`} onClick={() => { setTakeoffStep("calibrate"); setPickPts([]); }}>
                  {t("stepCalibrate")}
                </button>
                <button type="button" className={`pi-seg-btn${takeoffStep === "check" ? " active" : ""}`} disabled={!calibration} onClick={() => { setTakeoffStep("check"); setPickPts([]); }}>
                  {t("stepCheck")}
                </button>
                <button type="button" className={`pi-seg-btn${takeoffStep === "capture" ? " active" : ""}`} onClick={() => { setTakeoffStep("capture"); setPickPts([]); }}>
                  {t("stepCapture")}
                </button>
              </div>
              <div className="pi-file-actions">
                {pdfThumbs.length > 0 && (
                  <button type="button" className="pi-mini-btn" disabled={busy} onClick={() => { setActiveSheet(null); setError(""); }}>
                    {t("pdfBackToPages")}
                  </button>
                )}
                <button type="button" className="pi-mini-btn" disabled={busy} onClick={clearSelection}>{t("retry")}</button>
              </div>
            </div>

            <div className="pi-hint-bar">
              <span>{t(takeoffStep === "calibrate" ? "calibrateHint" : takeoffStep === "check" ? "checkHint" : "captureHint")}</span>
              {calibration && (
                <div className="pi-status-chips">
                  <span className="chip ok">{t("scaleReady").replace("%s", calibration.pixelsPerMetre.toFixed(1))}</span>
                  {lastCheck && (
                    <span className={`chip ${lastCheck.status === "pass" ? "ok" : lastCheck.status === "warn" ? "warn" : "risk"}`}>
                      {t(lastCheck.status === "pass" ? "checkPass" : lastCheck.status === "warn" ? "checkWarn" : "checkFail").replace("%s", lastCheck.errorPct.toFixed(1))}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="takeoff-stage pi-canvas-frame">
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
                      fill="rgba(0, 102, 255, 0.16)"
                      stroke="#0066FF"
                      strokeWidth={3}
                      vectorEffect="non-scaling-stroke"
                    />
                    <text
                      x={r.pixelPolygon.reduce((s, p) => s + p.x, 0) / r.pixelPolygon.length}
                      y={r.pixelPolygon.reduce((s, p) => s + p.y, 0) / r.pixelPolygon.length}
                      textAnchor="middle"
                      fontSize={Math.max(14, activeSheet.width / 42)}
                      fill="#1D4ED8"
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
                    stroke={takeoffStep === "check" ? "#D97706" : "#0066FF"}
                    strokeWidth={3}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {pickPts.map((pt, i) => (
                  <circle key={i} cx={pt.x} cy={pt.y} r={Math.max(5, activeSheet.width / 160)} fill={takeoffStep === "check" ? "#D97706" : "#0066FF"} stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                ))}
              </svg>
            </div>

            {(takeoffStep === "calibrate" || takeoffStep === "check") && (
              <div className="pi-control-card">
                <label className="plan2d-inline">
                  <span>{t("knownLength").replace("%s", bigUnit(units))}</span>
                  <input type="number" step="any" min={0.1} max={200} value={knownLenInput} onChange={(e) => setKnownLenInput(e.target.value)} style={{ width: 92 }} />
                </label>
                {takeoffStep === "calibrate" ? (
                  <>
                    <button type="button" className="pi-btn-primary compact" disabled={pickPts.length !== 2} onClick={applyTwoPointScale}>{t("applyScale")}</button>
                    {activeSheet.detectedScale && (
                      <button
                        type="button"
                        className="pi-mini-btn accent"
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
                  <button type="button" className="pi-btn-primary compact" disabled={pickPts.length !== 2 || !calibration} onClick={runDimensionCheck}>{t("verifyScale")}</button>
                )}
                {pickPts.length > 0 && <button type="button" className="pi-mini-btn ghost" onClick={() => setPickPts([])}>{t("clearPoints")}</button>}
              </div>
            )}

            {takeoffStep === "capture" && (
              <div className="pi-control-card">
                <label className="plan2d-inline">
                  <span>{t("roomKindLabel")}</span>
                  <select value={captureKind} onChange={(e) => setCaptureKind(e.target.value as Room["kind"])}>
                    {ROOM_KINDS.map((k) => <option key={k} value={k}>{t(k)}</option>)}
                  </select>
                </label>
                <div className="pi-control-spacer" />
                <button type="button" className="pi-btn-primary compact" disabled={!capturedRooms.length || busy} onClick={finalizeCapturedRooms}>
                  {t("proceedReview")}
                </button>
              </div>
            )}

            {capturedRooms.length > 0 && (
              <div className="pi-captured-list">
                <strong>{t("capturedCount").replace("%s", String(capturedRooms.length))}</strong>
                <div className="pi-captured-chips">
                  {capturedRooms.map((r, i) => (
                    <div key={r.id} className="pi-captured-chip">
                      <span>{i + 1}. {t(r.kind)} · {fmtArea(r.areaM2, units)}</span>
                      <button type="button" className="pi-chip-rm" onClick={() => setCapturedRooms((prev) => prev.filter((x) => x.id !== r.id))}>
                        {t("removeRoom")}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {busy && (
              <div className="pi-scanning-banner" role="status">
                <span className="pi-spinner" aria-hidden="true" />
                <div>
                  <b>{t("scanningTitle")}</b>
                  <p>{t("scanningSub")}</p>
                </div>
              </div>
            )}

            {error && <p className="pi-error-banner error" role="alert">{error}</p>}
          </div>
          <footer className="pi-footer pi-takeoff-footer">
            <span className="pi-footer-tip">{fileName}</span>
            <div className="pi-footer-actions">
              {capturedRooms.length > 0 && takeoffStep !== "capture" && (
                <button type="button" className="pi-btn-secondary" disabled={busy} onClick={finalizeCapturedRooms}>
                  {t("proceedReview")}
                </button>
              )}
              <button
                type="button"
                className="pi-btn-primary"
                data-testid="plan-takeoff-auto-recognize"
                disabled={busy || !activeSheet.pngBlob}
                onClick={() => void autoRecognizeActiveSheet()}
              >
                {busy && <span className="pi-spinner light" aria-hidden="true" />}
                <span>{t(busy ? "recognizing" : "autoRecognizePage")}</span>
              </button>
            </div>
          </footer>
        </div>
      ) : plan ? (
        <div className="plan-review pi-stage-wrap">
          <div className="pi-body">
            <div className="pi-stage-head">
              <div className="pi-review-summary">
                <h3>{t("review")}</h3>
                <div className="pi-review-stats">
                  <span className="pi-stat-badge primary">{fmtArea(plan.rooms.reduce((sum, room) => sum + room.area, 0), units)}</span>
                  <span className="pi-stat-badge">{t("roomsSummary").replace("%s", String(plan.rooms.length))}</span>
                  <span className="pi-stat-badge">
                    {fmtRoomLen(plan.bounds.maxX - plan.bounds.minX, units)} × {fmtRoomLen(plan.bounds.maxZ - plan.bounds.minZ, units)}
                  </span>
                  {autoWidthUsedM !== null && (
                    <span className="pi-stat-badge soft">{t("autoEstimatedBadge").replace("%s", String(autoWidthUsedM))}</span>
                  )}
                  {plan.recognition && (
                    <span className="pi-stat-badge engine" data-testid="plan-engine-badge">
                      {t(
                        plan.recognition.engine === "vision_ai"
                          ? "engineVision"
                          : plan.recognition.engine === "cv_vlm_hybrid"
                            ? "engineHybrid"
                            : plan.recognition.engine === "cad"
                              ? "engineCad"
                              : "engineCv",
                      )}
                    </span>
                  )}
                  {plan.recognition?.detectedAreaM2 && (
                    <span className="pi-stat-badge soft">
                      {t("detectedAreaBadge").replace("%s", String(plan.recognition.detectedAreaM2))}
                    </span>
                  )}
                </div>
              </div>
              <div className="pi-review-tools">
                {!isOnboarding && (
                  <ExportPlanButtons
                    fp={plan}
                    lang={lang}
                    units={units}
                    dxfLabel={t("exportDxf")}
                    pdfLabel={t("exportPdf")}
                    title={plan.name[lang]}
                    filenameBase="kanshan-imported-plan"
                  />
                )}
                {isRaster && selectedFile && (
                  <>
                    <button
                      type="button"
                      className="pi-mini-btn"
                      data-testid="plan-re-recognize-btn"
                      disabled={busy}
                      onClick={() => void reRecognizeCurrent({ forceRefresh: true, engine: "auto" })}
                    >
                      {t("reRecognize")}
                    </button>
                    <button
                      type="button"
                      className="pi-mini-btn"
                      data-testid="plan-switch-cv-btn"
                      disabled={busy}
                      onClick={() => void reRecognizeCurrent({ forceRefresh: true, engine: "cv" })}
                    >
                      {t("switchToCv")}
                    </button>
                    <button
                      type="button"
                      className="pi-mini-btn accent"
                      data-testid="plan-switch-interactive-btn"
                      disabled={busy}
                      onClick={() => {
                        setPlan(null);
                        void openRasterInteractive();
                      }}
                    >
                      {t("switchInteractive")}
                    </button>
                  </>
                )}
                {!isRaster && activeSheet && (
                  <>
                    <button
                      type="button"
                      className="pi-mini-btn"
                      data-testid="plan-re-recognize-btn"
                      disabled={busy}
                      onClick={() => void autoRecognizeSheet(activeSheet, { forceRefresh: true, engine: "auto" })}
                    >
                      {t("reRecognize")}
                    </button>
                    {pdfThumbs.length > 0 && (
                      <button
                        type="button"
                        className="pi-mini-btn"
                        disabled={busy}
                        onClick={() => {
                          setPlan(null);
                          setActiveSheet(null);
                          setError("");
                        }}
                      >
                        {t("pdfBackToPages")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="pi-mini-btn accent"
                      data-testid="plan-switch-interactive-btn"
                      disabled={busy}
                      onClick={() => {
                        setPlan(null);
                        setError("");
                      }}
                    >
                      {t("switchInteractive")}
                    </button>
                  </>
                )}
                <button type="button" className="pi-mini-btn" disabled={busy} onClick={clearSelection}>{t("retry")}</button>
              </div>
            </div>

            {excludedOutdoorZones.length > 0 && (
              <div
                className={`pi-outdoor-filter-banner${includeOutdoor ? " included" : ""}`}
                role="status"
                data-testid="plan-outdoor-filter-banner"
              >
                <span className="pi-outdoor-filter-dot" aria-hidden="true" />
                <span>
                  {t(includeOutdoor ? "outdoorIncludedBanner" : "outdoorFilteredBanner").replace("%s", outdoorSummary)}
                </span>
              </div>
            )}

            {(plan.recognition?.confidence === "low" ||
              plan.recognition?.confidence === "medium" ||
              (plan.recognition?.issues?.length ?? 0) > 0) && (
              <div
                className={`pi-low-conf-banner${plan.recognition?.confidence === "low" ? " is-severe" : ""}`}
                role="alert"
                data-testid="plan-low-confidence-tip"
              >
                <strong>
                  {plan.recognition?.issues?.length ? t("qualityAlertTitle") : t("lowConfidenceTip")}
                </strong>
                {plan.recognition?.issues && plan.recognition.issues.length > 0 && (
                  <ul className="pi-quality-issue-list" data-testid="plan-quality-issues">
                    {plan.recognition.issues.map((issue, idx) => (
                      <li key={`${issue.code}-${idx}`} data-issue-code={issue.code} data-severity={issue.severity}>
                        {issue.severity === "error" ? "⛔ " : "⚠️ "}
                        {issue.message[lang]}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="pi-toggle-bar">
              {sourceImage && !edit2dMode && (
                <div className="pi-overlay-control">
                  <label className={`pi-toggle-pill${showOverlay ? " on" : ""}`}>
                    <input
                      type="checkbox"
                      checked={showOverlay}
                      data-testid="plan-overlay-toggle"
                      onChange={(e) => setShowOverlay(e.target.checked)}
                    />
                    <span>{t("overlayToggle")}</span>
                  </label>
                  {showOverlay && (
                    <label className="pi-opacity-slider" aria-label={t("overlayOpacity")}>
                      <span>{Math.round(overlayOpacity * 100)}%</span>
                      <input
                        type="range"
                        min={10}
                        max={85}
                        step={5}
                        value={Math.round(overlayOpacity * 100)}
                        data-testid="plan-overlay-opacity"
                        onChange={(e) => setOverlayOpacity(Number(e.target.value) / 100)}
                      />
                    </label>
                  )}
                </div>
              )}
              <label className={`pi-toggle-pill${showDims ? " on" : ""}`}>
                <input type="checkbox" checked={showDims} onChange={(e) => setShowDims(e.target.checked)} />
                <span>{t("showDims")}</span>
              </label>
              {excludedOutdoorZones.length > 0 && !edit2dMode && (
                <label className={`pi-toggle-pill${includeOutdoor ? " on" : ""}`}>
                  <input
                    type="checkbox"
                    checked={includeOutdoor}
                    data-testid="plan-include-outdoor-toggle"
                    onChange={(e) => toggleIncludeOutdoor(e.target.checked)}
                  />
                  <span>{t("includeOutdoor")}</span>
                </label>
              )}
              {!edit2dMode && (
                <>
                  <label className={`pi-toggle-pill${drawRoomMode ? " on" : ""}`}>
                    <input
                      type="checkbox"
                      checked={drawRoomMode}
                      data-testid="plan-draw-room-toggle"
                      onChange={(e) => {
                        const on = e.target.checked;
                        setDrawRoomMode(on);
                        if (on) { setDragEdgeMode(false); setEditDoors(false); }
                        setDrawDraft(null);
                      }}
                    />
                    <span>{t("drawRoom")}</span>
                  </label>
                  <label className={`pi-toggle-pill${dragEdgeMode ? " on" : ""}`}>
                    <input
                      type="checkbox"
                      checked={dragEdgeMode}
                      data-testid="plan-drag-edge-toggle"
                      onChange={(e) => {
                        const on = e.target.checked;
                        setDragEdgeMode(on);
                        if (on) { setDrawRoomMode(false); setEditDoors(false); }
                        setEdgeDrag(null);
                      }}
                    />
                    <span>{t("dragEdge")}</span>
                  </label>
                  <label className={`pi-toggle-pill${editDoors ? " on" : ""}`}>
                    <input
                      type="checkbox"
                      checked={editDoors}
                      onChange={(e) => {
                        const on = e.target.checked;
                        setEditDoors(on);
                        if (on) { setDrawRoomMode(false); setDragEdgeMode(false); }
                      }}
                    />
                    <span>{t("door")}</span>
                  </label>
                </>
              )}
              <label className={`pi-toggle-pill${edit2dMode ? " on" : ""}`}>
                <input
                  type="checkbox"
                  checked={edit2dMode}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setEdit2dMode(on);
                    if (on) { setEditDoors(false); setDrawRoomMode(false); setDragEdgeMode(false); }
                  }}
                />
                <span>{t("edit2d")}</span>
              </label>
            </div>

            {drawRoomMode && !edit2dMode && (
              <div className="pi-quick-bar">
                <label className="plan2d-inline">
                  <span>{t("roomKindLabel")}</span>
                  <select value={drawRoomKind} onChange={(e) => setDrawRoomKind(e.target.value as Room["kind"])}>
                    {ROOM_KINDS.map((k) => <option key={k} value={k}>{t(k)}</option>)}
                  </select>
                </label>
                <span className="pi-quick-hint">{t("drawRoomHint")}</span>
              </div>
            )}

            {dragEdgeMode && !edit2dMode && <p className="pi-inline-hint">{t("dragEdgeHint")}</p>}

            <div className={`pi-canvas-frame${revealScan ? " is-revealing" : ""}`}>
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
                <PlanDiagram
                  fp={plan}
                  lang={lang}
                  showDimensions={showDims}
                  units={units}
                  revealRooms={revealScan}
                  underlayImage={sourceImage && showOverlay ? sourceImage : undefined}
                  underlayOpacity={sourceImage && showOverlay ? overlayOpacity : 0}
                  underlayRect={underlayRect}
                  interactiveMode={drawRoomMode || dragEdgeMode}
                  onPointerDownSvg={drawRoomMode ? handleCanvasPointerDown : undefined}
                  onPointerMoveSvg={drawRoomMode || dragEdgeMode ? handleCanvasPointerMove : undefined}
                  onPointerUpSvg={drawRoomMode || dragEdgeMode ? handleCanvasPointerUp : undefined}
                  onPick={editDoors && !drawRoomMode && !dragEdgeMode && !busy ? doorAt : undefined}
                >
                  {drawDraft && (() => {
                    const x = Math.min(drawDraft.start.x, drawDraft.end.x);
                    const z = Math.min(drawDraft.start.z, drawDraft.end.z);
                    const w = Math.abs(drawDraft.end.x - drawDraft.start.x);
                    const h = Math.abs(drawDraft.end.z - drawDraft.start.z);
                    const span = Math.max(plan.bounds.maxX - plan.bounds.minX, plan.bounds.maxZ - plan.bounds.minZ, 1);
                    return (
                      <g pointerEvents="none">
                        <rect
                          x={x}
                          y={z}
                          width={w}
                          height={h}
                          fill="rgba(37, 99, 235, 0.2)"
                          stroke="#2563EB"
                          strokeWidth={2.5}
                          strokeDasharray="6 4"
                          vectorEffect="non-scaling-stroke"
                        />
                        {w >= 0.4 && h >= 0.4 && (
                          <text
                            x={x + w / 2}
                            y={z + h / 2}
                            textAnchor="middle"
                            fontSize={Math.min(0.26, span / 44)}
                            fontWeight={600}
                            fill="#1D4ED8"
                          >
                            {fmtRoomLen(w, units)} × {fmtRoomLen(h, units)} · {fmtArea(w * h, units)}
                          </text>
                        )}
                      </g>
                    );
                  })()}
                  {dragEdgeMode &&
                    plan.rooms.map((room) =>
                      room.polygon.map((a, i) => {
                        const b = room.polygon[(i + 1) % room.polygon.length];
                        const dx = Math.abs(b.x - a.x);
                        const dz = Math.abs(b.z - a.z);
                        const isVert = dx < 0.06 && dz > 0.35;
                        const isHoriz = dz < 0.06 && dx > 0.35;
                        if (!isVert && !isHoriz) return null;
                        const axis = isVert ? "x" : "z";
                        const origVal = isVert ? (a.x + b.x) / 2 : (a.z + b.z) / 2;
                        const active = edgeDrag && edgeDrag.roomId === room.id && edgeDrag.axis === axis && Math.abs(edgeDrag.origVal - origVal) < 0.05;
                        const drawX1 = isVert ? (active ? edgeDrag.curVal : a.x) : a.x;
                        const drawX2 = isVert ? (active ? edgeDrag.curVal : b.x) : b.x;
                        const drawZ1 = isHoriz ? (active ? edgeDrag.curVal : a.z) : a.z;
                        const drawZ2 = isHoriz ? (active ? edgeDrag.curVal : b.z) : b.z;
                        return (
                          <line
                            key={`edge-${room.id}-${i}`}
                            x1={drawX1}
                            y1={drawZ1}
                            x2={drawX2}
                            y2={drawZ2}
                            stroke={active ? "#DC2626" : "#2563EB"}
                            strokeWidth={active ? 6 : 5}
                            strokeOpacity={active ? 0.95 : 0.65}
                            vectorEffect="non-scaling-stroke"
                            style={{ cursor: isVert ? "ew-resize" : "ns-resize" }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const svg = e.currentTarget.ownerSVGElement;
                              if (svg) svg.setPointerCapture(e.pointerId);
                              setEdgeDrag({
                                roomId: room.id,
                                axis,
                                origVal,
                                curVal: origVal,
                                edgeMin: isVert ? Math.min(a.z, b.z) : Math.min(a.x, b.x),
                                edgeMax: isVert ? Math.max(a.z, b.z) : Math.max(a.x, b.x),
                              });
                            }}
                          />
                        );
                      }),
                    )}
                </PlanDiagram>
              )}
              {revealScan && (
                <>
                  <div className="pi-review-scan-beam" aria-hidden="true" />
                  <div className="pi-review-scan-pill" aria-hidden="true">
                    <span className="pi-ready-dot" />
                    {t("aiDetectedBadge").replace("%s", String(plan.rooms.length))}
                  </div>
                </>
              )}
            </div>

            {editDoors && !edit2dMode && <p className="pi-inline-hint">{t("doors")}</p>}

            {sourceImage && (
              <details className="pi-original-details">
                <summary>{t("original")}</summary>
                <div className="pi-original-body">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="plan-original" src={sourceImage} alt={t("original")} />
                </div>
              </details>
            )}

            <div className="pi-structural-note">
              <span className="pi-structural-dot" aria-hidden="true" />
              <p>{t("structural")}</p>
            </div>

            {mergeableAdjacentPairs.length > 0 && !edit2dMode && (
              <div className="pi-merge-bar" data-testid="plan-merge-adjacent-bar">
                <span className="pi-merge-label">{t("mergeAdjacentLabel")}</span>
                <div className="pi-merge-chips">
                  {mergeableAdjacentPairs.map((pair) => (
                    <button
                      key={pair.wallId}
                      type="button"
                      className="pi-mini-btn"
                      data-testid={`plan-merge-btn-${pair.wallId}`}
                      disabled={busy}
                      onClick={() => mergeAdjacentRooms(pair.wallId)}
                    >
                      {pair.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="plan-room-list pi-room-grid">
              {plan.rooms.map((room) => (
                <div key={room.id} className="pi-room-card">
                  <div className="pi-room-card-head">
                    <input
                      type="text"
                      className="pi-room-name-input"
                      value={room.name[lang]}
                      aria-label={t("renameRoom")}
                      disabled={busy}
                      onChange={(e) => renameRoom(room.id, e.target.value)}
                    />
                    <span className="pi-room-area">{fmtArea(room.area, units)}</span>
                    {plan.rooms.length > 1 && (
                      <button
                        type="button"
                        className="pi-room-del-btn"
                        title={t("removeRoom")}
                        aria-label={t("removeRoom")}
                        disabled={busy}
                        onClick={() => removePlanRoom(room.id)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                  <label className="pi-room-kind-label">
                    <select
                      value={room.kind}
                      disabled={busy}
                      onChange={(e) => {
                        const kind = ROOM_KINDS.find((k) => k === e.target.value);
                        if (!kind) return;
                        changeRoomKind(room.id, kind);
                      }}
                    >
                      {ROOM_KINDS.map((kind) => <option key={kind} value={kind}>{t(kind)}</option>)}
                    </select>
                  </label>
                </div>
              ))}
            </div>

            {error && <p className="pi-error-banner error" role="alert">{error}</p>}
          </div>

          {(() => {
            const hasQualityAlerts = Boolean(
              plan.recognition &&
                (plan.recognition.confidence !== "high" || (plan.recognition.issues?.length ?? 0) > 0),
            );
            const mustConfirm = !isOnboarding || hasQualityAlerts;
            return (
          <footer className="pi-footer pi-review-footer">
            {isOnboarding && !hasQualityAlerts ? (
              <p className="pi-onboarding-hint" data-testid="plan-import-onboarding-hint">
                {t("onboardingReviewHint")}
              </p>
            ) : (
              <label className={`pi-confirm-check${confirmed ? " checked" : ""}`} data-testid="plan-confirm-check">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                <span>{hasQualityAlerts ? t("confirmAfterAlert") : t("confirm")}</span>
              </label>
            )}
            <div className="pi-footer-actions">
              {onCreateNow ? (
                <>
                  <button
                    type="button"
                    className="pi-btn-secondary"
                    data-testid="plan-import-use-draft"
                    disabled={(mustConfirm && !confirmed) || busy}
                    onClick={async () => {
                      setBusy(true);
                      setError("");
                      if (!(await onSave(plan, underlayDataUrl || undefined))) setError(t("failed"));
                      setBusy(false);
                    }}
                  >
                    <span>{t("importDraftOnly")}</span>
                  </button>
                  <button
                    type="button"
                    className="pi-btn-primary"
                    data-testid="plan-import-create-now"
                    disabled={(mustConfirm && !confirmed) || busy}
                    onClick={async () => {
                      setBusy(true);
                      setError("");
                      if (!(await onCreateNow(plan, fileName, underlayDataUrl || undefined))) setError(t("failed"));
                      setBusy(false);
                    }}
                  >
                    {busy && <span className="pi-spinner light" aria-hidden="true" />}
                    <span>{t(busy ? "creating3d" : "createNow3d")}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="pi-btn-primary"
                  disabled={!confirmed || busy}
                  onClick={async () => {
                    setBusy(true);
                    setError("");
                    if (!await onSave(plan, underlayDataUrl || undefined)) setError(t("failed"));
                    setBusy(false);
                  }}
                >
                  {busy && <span className="pi-spinner light" aria-hidden="true" />}
                  <span>{t(busy ? "saving" : "start")}</span>
                </button>
              )}
            </div>
          </footer>
            );
          })()}
        </div>
      ) : null}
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
      {/* UFH connected supply/return trunks & coils (smooth circular-arc bends) */}
      {layers.heating &&
        heat?.enabled &&
        heat.loops.map((loop) => {
          const supD = heatingPathToSvgD(loop.supplyTrunk);
          const coilD = heatingPathToSvgD(loop.path);
          const retD = heatingPathToSvgD(loop.returnTrunk);
          return (
            <g key={`mh-${loop.id}`}>
              {supD && (
                <path
                  d={supD}
                  fill="none"
                  stroke="#EA580C"
                  strokeWidth={1.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  opacity={0.85}
                />
              )}
              {coilD && (
                <path
                  d={coilD}
                  fill="none"
                  stroke="#F97316"
                  strokeWidth={1.15}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  opacity={0.78}
                />
              )}
              {retD && (
                <path
                  d={retD}
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth={1.4}
                  strokeDasharray="4 2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  opacity={0.82}
                />
              )}
            </g>
          );
        })}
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
  const effectiveClues = useMemo(
    () => getEffectiveWallClues(fp, { electric: design?.electric }),
    [fp, design?.electric],
  );
  const labels = effectiveClues.filter((clue) => clue.reason === "label" || clue.reason === "shelter" || clue.reason === "counterweight").length;
  const thick = effectiveClues.filter((clue) => clue.reason === "thick" || clue.reason === "solid_fill").length;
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
      <div className="plan-structural-legend muted tiny" data-testid="plan-tools-wall-legend">
        <span><b className="kj-wall-swatch-solid" /> {STRUCTURAL_LEGEND_COPY.loadBearing[lang]}</span>
        <span><b className="kj-wall-swatch-hollow" /> {STRUCTURAL_LEGEND_COPY.partition[lang]}</span>
      </div>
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
