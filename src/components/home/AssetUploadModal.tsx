"use client";

// Stage 9: Custom Showroom Texture Cropper & .glb 3D Model Upload Modal.
// - Interactive HTML5 Canvas cropper + live 3×3 seamless tiled preview + real-world mm dimensions -> apply to floor/wall.
// - Strict client-side + server-side .glb magic byte (0x46546C67) & 15 MB validation + Three.js GLTFLoader auto-bounding-box measurement.
import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  MAX_GLB_BYTES,
  customAssetUrl,
  validateGlbBinary,
  type CustomAssetsState,
  type CustomGlbAsset,
  type CustomTextureAsset,
} from "@/lib/home/customAssets";
import { RASTER_IMAGE_ACCEPT, detectImageFormatFromFile } from "@/lib/home/imageFormats";
import { tr } from "@/lib/home/electric/labels";
import type { Design, Floorplan, I18n, Lang } from "@/lib/home/types";
import { useAuth } from "@/components/auth/AuthProvider";
import { Icon } from "./ui";

const L = {
  title: tr("Custom Showroom Assets", "上传素材 · 展厅贴图与 3D 模型", "上傳素材 · 展廳貼圖與 3D 模型", "カスタム素材アップロード（テクスチャ & GLB）"),
  subtitle: tr(
    "Crop a real tile/flooring showroom photo into a seamless PBR texture, or import your own .glb furniture model.",
    "把门店拍的真实瓷砖/地板照片裁剪为无缝贴图直接铺进 3D，或上传自己的 .glb 家具模型自动量尺摆放。",
    "將門市拍嘅真實瓷磚/地板相裁剪為無縫貼圖直接鋪入 3D，或上傳自己嘅 .glb 傢俬模型自動量尺擺放。",
    "ショールームのタイル・床材写真をシームレス貼付したり、手元の .glb 3D家具モデルを自動採寸して配置できます。",
  ),
  tabTexture: tr("Showroom Texture Cropper", "展厅贴图裁剪", "展廳貼圖裁剪", "テクスチャ切り抜き"),
  tabGlb: tr("3D Model (.glb)", "上传 .glb 3D 模型", "上傳 .glb 3D 模型", ".glb 3Dモデル"),
  dropTexture: tr("Choose a JPG / JPEG / PNG / WebP photo of tile, wood, or stone", "选择门店实拍瓷砖 / 地板 / 岩板照片（JPG / JPEG / PNG / WebP）", "選擇門市實拍瓷磚 / 地板 / 岩板照片（JPG / JPEG / PNG / WebP）", "タイル・床材の写真を選択（JPG・JPEG・PNG・WebP）"),
  dropGlb: tr("Choose a binary glTF 2.0 (.glb) 3D model (max 15 MB)", "选择二进制 glTF 2.0 (.glb) 3D 模型（≤ 15 MB）", "選擇二進位 glTF 2.0 (.glb) 3D 模型（≤ 15 MB）", "バイナリ glTF 2.0 (.glb) ファイルを選択（最大15MB）"),
  cropHint: tr("Drag inside box to pan · drag corner handle to resize repeat region", "拖动选框移动裁剪区 · 拖动右下角手柄调整重复区域", "拖動選框移動裁剪區 · 拖動右下角手柄調整重複區域", "枠内ドラッグで移動・右下ハンドルでサイズ調整"),
  livePreview: tr("Live seamless 3×3 tiled preview", "实时 3×3 无缝平铺预览", "即時 3×3 無縫平鋪預覽", "リアルタイム 3×3 シームレスプレビュー"),
  aspectFree: tr("Free", "自由", "自由", "フリー"),
  aspectSquare: tr("1:1 Square", "1:1 方砖", "1:1 方磚", "1:1 正方形"),
  aspectPlank: tr("2:1 Plank", "2:1 长砖/地板", "2:1 長磚/地板", "2:1 長方形"),
  assetName: tr("Name", "素材名称", "素材名稱", "素材名"),
  widthMm: tr("Real width (mm)", "真实宽度 (mm)", "真實闊度 (mm)", "実寸幅 (mm)"),
  heightMm: tr("Real length (mm)", "真实长度 (mm)", "真實長度 (mm)", "実寸長さ (mm)"),
  applySurface: tr("Apply to surface", "应用位置", "套用位置", "適用先"),
  surfaceFloor: tr("Room floor", "房间地面", "房間地面", "部屋の床"),
  surfaceWall: tr("Room wall", "房间墙面", "房間牆面", "部屋の壁"),
  targetRoom: tr("Target room", "目标房间", "目標房間", "対象ルーム"),
  allWalls: tr("All walls", "全屋墙面", "全屋牆面", "すべての壁"),
  uploadApplyTex: tr("Upload & Apply to 3D", "上传并直接铺进 3D", "上傳並直接鋪入 3D", "アップロードして3Dに適用"),
  uploadPlaceGlb: tr("Upload & Place in 3D", "上传并摆进 3D 户型", "上傳並擺入 3D 戶型", "アップロードして3Dに配置"),
  uploading: tr("Uploading…", "上传中…", "上傳中…", "アップロード中…"),
  measuring: tr("Measuring bounding box…", "正在自动测量包围盒尺寸…", "正在自動測量包圍盒尺寸…", "バウンディングボックスを自動計測中…"),
  measuredOk: tr("Auto-measured bounding box (metres)", "已通过 GLTFLoader 自动测出真实包围盒尺寸（米）", "已透過 GLTFLoader 自動測出真實包圍盒尺寸（米）", "GLTFLoader による自動計測サイズ（m）"),
  dimW: tr("Width (m)", "宽 W (m)", "闊 W (m)", "幅 W (m)"),
  dimD: tr("Depth (m)", "深 D (m)", "深 D (m)", "奥行 D (m)"),
  dimH: tr("Height (m)", "高 H (m)", "高 H (m)", "高さ H (m)"),
  savedLibrary: tr("Uploaded assets in this plan", "本方案已上传素材库", "本方案已上傳素材庫", "このプランのカスタム素材"),
  noAssetsYet: tr("No custom textures or .glb models uploaded yet.", "暂未上传自定义贴图或 3D 模型。", "暫未上傳自訂貼圖或 3D 模型。", "カスタム素材はまだありません。"),
  applyAgain: tr("Apply", "应用", "套用", "適用"),
  placeAgain: tr("Place", "摆放", "擺放", "配置"),
  clearOverride: tr("Reset surface", "恢复默认", "恢復預設", "標準に戻す"),
  remove: tr("Delete", "删除", "刪除", "削除"),
  close: tr("Close", "关闭", "關閉", "閉じる"),
  readOnlyHint: tr("Uploading custom assets is disabled in read-only Demo Mode.", "只读演示模式下暂不支持上传自定义素材。", "唯讀演示模式下暫不支援上傳自訂素材。", "閲覧専用デモモードではアップロードできません。"),
};

type CropRect = { x: number; y: number; w: number; h: number }; // normalized [0..1]

type Props = {
  designId: string;
  fp: Floorplan;
  customAssets?: CustomAssetsState;
  lang: Lang;
  locked: boolean;
  initialTab?: "texture" | "glb";
  initialSurface?: "floor" | "wall";
  initialRoomId?: string;
  onClose: () => void;
  onStateUpdated: (payload: { design: Design; budget: import("@/lib/home/types").Budget; compliance: import("@/lib/home/types").ComplianceIssue[] }) => void;
  onPatchCustomAssets: (next: CustomAssetsState) => Promise<boolean>;
  onPlaceCustomGlb: (assetId: string, roomId: string) => Promise<boolean>;
};

export function AssetUploadModal(props: Props) {
  const { designId, fp, customAssets, lang, locked } = props;
  const { handleAuthRequired } = useAuth();
  const t = (x: I18n) => x[lang];

  const [tab, setTab] = useState<"texture" | "glb">(props.initialTab ?? "texture");
  const [surface, setSurface] = useState<"floor" | "wall">(props.initialSurface ?? "floor");
  const [roomId, setRoomId] = useState<string>(
    props.initialRoomId ?? fp.rooms.find((r) => r.kind === "living")?.id ?? fp.rooms[0]?.id ?? "",
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Texture cropper state
  const [texName, setTexName] = useState("");
  const [widthMm, setWidthMm] = useState(800);
  const [heightMm, setHeightMm] = useState(800);
  const [aspectMode, setAspectMode] = useState<"free" | "square" | "plank">("square");
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<CropRect>({ x: 0.12, y: 0.12, w: 0.76, h: 0.76 });
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragModeRef = useRef<{ kind: "move" | "resize"; startX: number; startY: number; startCrop: CropRect } | null>(null);

  // GLB upload state
  const [glbFile, setGlbFile] = useState<File | null>(null);
  const [glbName, setGlbName] = useState("");
  const [glbDims, setGlbDims] = useState<{ w: number; d: number; h: number }>({ w: 1.0, d: 0.8, h: 0.85 });
  const [glbMeasuring, setGlbMeasuring] = useState(false);
  const [glbMeasured, setGlbMeasured] = useState(false);

  // Escape key closes modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  // Render interactive cropper canvas + live 3×3 seamless tiled preview canvas
  const drawCanvases = useCallback(() => {
    const img = sourceImg;
    const cc = cropCanvasRef.current;
    const pc = previewCanvasRef.current;
    if (!img || !cc || !pc) return;

    // 1. Source image + crop overlay
    const cw = cc.width;
    const ch = cc.height;
    const g = cc.getContext("2d")!;
    g.clearRect(0, 0, cw, ch);
    g.fillStyle = "#F1F5F9";
    g.fillRect(0, 0, cw, ch);
    g.drawImage(img, 0, 0, cw, ch);

    const rx = crop.x * cw;
    const ry = crop.y * ch;
    const rw = crop.w * cw;
    const rh = crop.h * ch;

    // Dim outside crop region
    g.fillStyle = "rgba(15, 23, 42, 0.48)";
    g.fillRect(0, 0, cw, ry);
    g.fillRect(0, ry + rh, cw, ch - (ry + rh));
    g.fillRect(0, ry, rx, rh);
    g.fillRect(rx + rw, ry, cw - (rx + rw), rh);

    // Crisp blue selection frame + 3x3 rule-of-thirds guides + resize handle
    g.strokeStyle = "#2563EB";
    g.lineWidth = 2;
    g.strokeRect(rx + 1, ry + 1, Math.max(2, rw - 2), Math.max(2, rh - 2));
    g.strokeStyle = "rgba(255, 255, 255, 0.45)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(rx + rw / 3, ry); g.lineTo(rx + rw / 3, ry + rh);
    g.moveTo(rx + (rw * 2) / 3, ry); g.lineTo(rx + (rw * 2) / 3, ry + rh);
    g.moveTo(rx, ry + rh / 3); g.lineTo(rx + rw, ry + rh / 3);
    g.moveTo(rx, ry + (rh * 2) / 3); g.lineTo(rx + rw, ry + (rh * 2) / 3);
    g.stroke();

    // Bottom-right resize handle
    g.fillStyle = "#2563EB";
    g.fillRect(rx + rw - 11, ry + rh - 11, 11, 11);
    g.strokeStyle = "#FFFFFF";
    g.lineWidth = 1.5;
    g.strokeRect(rx + rw - 10, ry + rh - 10, 9, 9);

    // 2. Live 3×3 seamless tiled repeat preview
    const pw = pc.width;
    const ph = pc.height;
    const pg = pc.getContext("2d")!;
    pg.clearRect(0, 0, pw, ph);
    const sx = crop.x * img.naturalWidth;
    const sy = crop.y * img.naturalHeight;
    const sw = Math.max(1, crop.w * img.naturalWidth);
    const sh = Math.max(1, crop.h * img.naturalHeight);
    const cols = 3;
    const rows = 3;
    const cellW = pw / cols;
    const cellH = ph / rows;
    for (let rIdx = 0; rIdx < rows; rIdx++) {
      for (let cIdx = 0; cIdx < cols; cIdx++) {
        pg.drawImage(img, sx, sy, sw, sh, cIdx * cellW, rIdx * cellH, cellW + 0.5, cellH + 0.5);
      }
    }
    // Subtle tile repeat guide lines
    pg.strokeStyle = "rgba(37, 99, 235, 0.22)";
    pg.lineWidth = 1;
    for (let i = 1; i < cols; i++) {
      pg.beginPath();
      pg.moveTo(i * cellW, 0);
      pg.lineTo(i * cellW, ph);
      pg.stroke();
    }
    for (let j = 1; j < rows; j++) {
      pg.beginPath();
      pg.moveTo(0, j * cellH);
      pg.lineTo(pw, j * cellH);
      pg.stroke();
    }
  }, [sourceImg, crop]);

  useEffect(() => {
    drawCanvases();
  }, [drawCanvases]);

  const applyAspectPreset = (mode: "free" | "square" | "plank") => {
    setAspectMode(mode);
    if (mode === "square") {
      setCrop((c) => {
        const s = Math.min(0.84, Math.min(c.w, c.h));
        return { x: Math.min(1 - s, c.x), y: Math.min(1 - s, c.y), w: s, h: s };
      });
    } else if (mode === "plank") {
      setCrop((c) => {
        const w = Math.min(0.9, Math.max(0.4, c.w));
        const h = Math.max(0.2, Math.min(0.85, w * 0.5));
        return { x: Math.min(1 - w, c.x), y: Math.min(1 - h, c.y), w, h };
      });
    }
  };

  const handleTextureFile = (file: File | undefined) => {
    setError("");
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setError("Image exceeds 20 MB limit.");
      return;
    }
    if (!detectImageFormatFromFile(file)) {
      setError("Please choose a JPG, JPEG, PNG, or WebP image.");
      return;
    }
    setTexName((cur) => cur || file.name.replace(/\.[^.]+$/, "").slice(0, 48));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setSourceImg(img);
      setCrop({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError("Could not decode image file.");
    };
    img.src = url;
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cc = cropCanvasRef.current;
    if (!cc || !sourceImg) return;
    const rect = cc.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const nearCorner = Math.abs(nx - (crop.x + crop.w)) < 0.08 && Math.abs(ny - (crop.y + crop.h)) < 0.08;
    const inside = nx >= crop.x && nx <= crop.x + crop.w && ny >= crop.y && ny <= crop.y + crop.h;
    if (!nearCorner && !inside) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragModeRef.current = {
      kind: nearCorner ? "resize" : "move",
      startX: nx,
      startY: ny,
      startCrop: { ...crop },
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragModeRef.current;
    const cc = cropCanvasRef.current;
    if (!drag || !cc) return;
    const rect = cc.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const dx = nx - drag.startX;
    const dy = ny - drag.startY;
    if (drag.kind === "move") {
      setCrop({
        ...drag.startCrop,
        x: Math.max(0, Math.min(1 - drag.startCrop.w, drag.startCrop.x + dx)),
        y: Math.max(0, Math.min(1 - drag.startCrop.h, drag.startCrop.y + dy)),
      });
    } else {
      let w = Math.max(0.15, Math.min(1 - drag.startCrop.x, drag.startCrop.w + dx));
      let h = Math.max(0.15, Math.min(1 - drag.startCrop.y, drag.startCrop.h + dy));
      if (aspectMode === "square") {
        const s = Math.min(w, h, 1 - drag.startCrop.x, 1 - drag.startCrop.y);
        w = s;
        h = s;
      } else if (aspectMode === "plank") {
        h = Math.max(0.15, Math.min(1 - drag.startCrop.y, w * 0.5));
      }
      setCrop({ ...drag.startCrop, w, h });
    }
  };

  const handleCanvasPointerUp = () => {
    dragModeRef.current = null;
  };

  const handleUploadTexture = async () => {
    if (locked || busy || !sourceImg) return;
    setBusy(true);
    setError("");
    try {
      const outW = Math.min(1024, Math.max(256, Math.round(crop.w * sourceImg.naturalWidth)));
      const outH = Math.min(1024, Math.max(256, Math.round(crop.h * sourceImg.naturalHeight)));
      const off = document.createElement("canvas");
      off.width = outW;
      off.height = outH;
      const g = off.getContext("2d")!;
      g.drawImage(
        sourceImg,
        crop.x * sourceImg.naturalWidth,
        crop.y * sourceImg.naturalHeight,
        crop.w * sourceImg.naturalWidth,
        crop.h * sourceImg.naturalHeight,
        0,
        0,
        outW,
        outH,
      );
      const blob = await new Promise<Blob | null>((resolve) => off.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob) throw new Error("Failed to encode cropped texture.");

      const fd = new FormData();
      fd.set("kind", "texture");
      fd.set("name", texName.trim() || "Showroom Texture");
      fd.set("widthMm", String(widthMm));
      fd.set("heightMm", String(heightMm));
      fd.set("surface", surface);
      if (roomId) fd.set("applyRoomId", roomId);
      fd.set("file", new File([blob], "texture.jpg", { type: "image/jpeg" }));

      const res = await fetch(`/api/designs/${designId}/assets`, { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (
        handleAuthRequired(res, data, {
          actionLabel: "上传自定义展厅贴图",
          onAuthed: () => {
            void handleUploadTexture();
          },
        })
      ) {
        return;
      }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      props.onStateUpdated({ design: data.design, budget: data.budget, compliance: data.compliance });
      props.onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Handle .glb selection: validate magic bytes (0x46546C67) + measure bounding box via Three.js GLTFLoader
  const handleGlbFile = async (file: File | undefined) => {
    setError("");
    setGlbMeasured(false);
    setGlbFile(null);
    if (!file) return;
    if (file.size > MAX_GLB_BYTES) {
      setError(`GLB exceeds ${Math.round(MAX_GLB_BYTES / (1024 * 1024))} MB limit.`);
      return;
    }
    try {
      const ab = await file.arrayBuffer();
      const check = validateGlbBinary(new Uint8Array(ab));
      if (!check.ok) {
        setError(check.error);
        return;
      }
      setGlbFile(file);
      setGlbName((cur) => cur || file.name.replace(/\.glb$/i, "").slice(0, 48));
      setGlbMeasuring(true);

      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      const loader = new GLTFLoader();
      const parsed = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        loader.parse(ab, "", (gltf) => resolve(gltf), (err) => reject(err));
      });
      const box = new THREE.Box3().setFromObject(parsed.scene);
      const size = box.getSize(new THREE.Vector3());
      const valid = (n: number, fb: number) => (Number.isFinite(n) && n > 0.02 ? Math.round(Math.max(0.1, Math.min(6, n)) * 100) / 100 : fb);
      setGlbDims({ w: valid(size.x, 1), d: valid(size.z, 0.8), h: valid(size.y, 0.85) });
      setGlbMeasured(true);
    } catch (e) {
      setError(`Could not parse .glb geometry: ${(e as Error).message}`);
    } finally {
      setGlbMeasuring(false);
    }
  };

  const handleUploadGlb = async () => {
    if (locked || busy || !glbFile) return;
    setBusy(true);
    setError("");
    try {
      const fd = new FormData();
      fd.set("kind", "glb");
      fd.set("name", glbName.trim() || glbFile.name.replace(/\.glb$/i, ""));
      fd.set("w", String(glbDims.w));
      fd.set("d", String(glbDims.d));
      fd.set("h", String(glbDims.h));
      fd.set("autoPlace", "1");
      if (roomId && roomId !== "*") fd.set("applyRoomId", roomId);
      fd.set("file", glbFile);

      const res = await fetch(`/api/designs/${designId}/assets`, { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (
        handleAuthRequired(res, data, {
          actionLabel: "上传自定义 .glb 3D 模型",
          onAuthed: () => {
            void handleUploadGlb();
          },
        })
      ) {
        return;
      }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      props.onStateUpdated({ design: data.design, budget: data.budget, compliance: data.compliance });
      props.onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAsset = async (assetId: string) => {
    if (locked || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/designs/${designId}/assets?assetId=${encodeURIComponent(assetId)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      props.onStateUpdated({ design: data.design, budget: data.budget, compliance: data.compliance });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleReapplyTexture = async (asset: CustomTextureAsset) => {
    if (locked || busy) return;
    const next: CustomAssetsState = customAssets ? structuredClone(customAssets) : { items: [] };
    const targetRoom = roomId || fp.rooms[0]?.id || "*";
    if (surface === "floor" && targetRoom !== "*") {
      next.roomFloors = { ...(next.roomFloors ?? {}), [targetRoom]: { assetId: asset.id, widthMm: asset.widthMm, heightMm: asset.heightMm } };
    } else {
      next.roomWalls = { ...(next.roomWalls ?? {}), [targetRoom]: { assetId: asset.id, widthMm: asset.widthMm, heightMm: asset.heightMm } };
    }
    const ok = await props.onPatchCustomAssets(next);
    if (ok) props.onClose();
  };

  const handleClearSurface = async () => {
    if (locked || busy || !customAssets) return;
    const next = structuredClone(customAssets);
    if (surface === "floor" && next.roomFloors && roomId) {
      delete next.roomFloors[roomId];
    } else if (surface === "wall" && next.roomWalls && roomId) {
      delete next.roomWalls[roomId];
    }
    await props.onPatchCustomAssets(next);
  };

  const savedTextures = (customAssets?.items ?? []).filter((a): a is CustomTextureAsset => a.kind === "texture");
  const savedModels = (customAssets?.items ?? []).filter((a): a is CustomGlbAsset => a.kind === "glb");

  return (
    <div className="asset-modal-backdrop" onClick={props.onClose}>
      <div
        className="asset-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t(L.title)}
        data-testid="asset-upload-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="asset-modal-head">
          <div>
            <h3>{t(L.title)}</h3>
            <p className="muted tiny">{t(L.subtitle)}</p>
          </div>
          <button
            type="button"
            className="icon-btn wb-close-btn"
            aria-label={t(L.close)}
            data-testid="asset-modal-close"
            onClick={props.onClose}
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <div className="ks-segmented asset-modal-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "texture"}
            data-testid="asset-tab-texture"
            onClick={() => { setTab("texture"); setError(""); }}
          >
            {t(L.tabTexture)}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "glb"}
            data-testid="asset-tab-glb"
            onClick={() => { setTab("glb"); setError(""); }}
          >
            {t(L.tabGlb)}
          </button>
        </div>

        {locked && (
          <div className="asset-modal-warn" role="status">{t(L.readOnlyHint)}</div>
        )}
        {error && (
          <div className="asset-modal-error" role="alert" data-testid="asset-modal-error">{error}</div>
        )}

        {tab === "texture" ? (
          <div className="asset-modal-body">
            <label className="drop-zone asset-drop">
              <input
                type="file"
                accept={RASTER_IMAGE_ACCEPT}
                disabled={locked || busy}
                data-testid="texture-file-input"
                onChange={(e) => handleTextureFile(e.target.files?.[0])}
              />
              <Icon name="upload" size={20} />
              <span>{t(L.dropTexture)}</span>
            </label>

            {sourceImg && (
              <div className="asset-crop-grid">
                <div className="asset-crop-col">
                  <div className="row-between">
                    <small className="muted tiny">{t(L.cropHint)}</small>
                    <div className="asset-aspect-pills">
                      {(["square", "plank", "free"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`scope-chip${aspectMode === m ? " active" : ""}`}
                          onClick={() => applyAspectPreset(m)}
                        >
                          {m === "square" ? t(L.aspectSquare) : m === "plank" ? t(L.aspectPlank) : t(L.aspectFree)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <canvas
                    ref={cropCanvasRef}
                    width={360}
                    height={260}
                    className="asset-crop-canvas"
                    data-testid="texture-crop-canvas"
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                  />
                </div>
                <div className="asset-crop-col">
                  <small className="muted tiny">{t(L.livePreview)}</small>
                  <canvas
                    ref={previewCanvasRef}
                    width={240}
                    height={240}
                    className="asset-preview-canvas"
                    data-testid="texture-preview-canvas"
                  />
                </div>
              </div>
            )}

            <div className="asset-form-grid">
              <label className="field">
                <span>{t(L.assetName)}</span>
                <input
                  type="text"
                  value={texName}
                  maxLength={60}
                  placeholder="800×800 Travertine"
                  disabled={locked || busy}
                  onChange={(e) => setTexName(e.target.value)}
                />
              </label>
              <label className="field">
                <span>{t(L.widthMm)}</span>
                <input
                  type="number"
                  min={50}
                  max={5000}
                  step={50}
                  value={widthMm}
                  disabled={locked || busy}
                  data-testid="texture-width-mm"
                  onChange={(e) => setWidthMm(Number(e.target.value) || 800)}
                />
              </label>
              <label className="field">
                <span>{t(L.heightMm)}</span>
                <input
                  type="number"
                  min={50}
                  max={5000}
                  step={50}
                  value={heightMm}
                  disabled={locked || busy}
                  data-testid="texture-height-mm"
                  onChange={(e) => setHeightMm(Number(e.target.value) || 800)}
                />
              </label>
              <label className="field">
                <span>{t(L.applySurface)}</span>
                <select
                  value={surface}
                  disabled={locked || busy}
                  onChange={(e) => setSurface(e.target.value === "wall" ? "wall" : "floor")}
                >
                  <option value="floor">{t(L.surfaceFloor)}</option>
                  <option value="wall">{t(L.surfaceWall)}</option>
                </select>
              </label>
              <label className="field">
                <span>{t(L.targetRoom)}</span>
                <select
                  value={roomId}
                  disabled={locked || busy}
                  onChange={(e) => setRoomId(e.target.value)}
                >
                  {surface === "wall" && <option value="*">{t(L.allWalls)}</option>}
                  {fp.rooms.map((r) => (
                    <option key={r.id} value={r.id}>{r.name[lang]}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="asset-size-presets">
              {[[600, 600], [800, 800], [750, 1500], [200, 1200]].map(([w, h]) => (
                <button
                  key={`${w}x${h}`}
                  type="button"
                  className="scope-chip"
                  disabled={locked || busy}
                  onClick={() => { setWidthMm(w); setHeightMm(h); }}
                >
                  {w}×{h} mm
                </button>
              ))}
            </div>

            <div className="asset-modal-foot">
              <button type="button" className="btn-pill ghost small" disabled={locked || busy} onClick={() => void handleClearSurface()}>
                {t(L.clearOverride)}
              </button>
              <button
                type="button"
                className="btn-pill primary small"
                disabled={locked || busy || !sourceImg}
                data-testid="texture-upload-submit"
                onClick={() => void handleUploadTexture()}
              >
                {busy ? t(L.uploading) : t(L.uploadApplyTex)}
              </button>
            </div>
          </div>
        ) : (
          <div className="asset-modal-body">
            <label className="drop-zone asset-drop">
              <input
                type="file"
                accept=".glb,model/gltf-binary"
                disabled={locked || busy}
                data-testid="glb-file-input"
                onChange={(e) => void handleGlbFile(e.target.files?.[0])}
              />
              <Icon name="cube" size={20} />
              <span>{glbFile ? `${glbFile.name} (${(glbFile.size / 1024).toFixed(1)} KB)` : t(L.dropGlb)}</span>
            </label>

            {glbMeasuring && <p className="muted tiny">{t(L.measuring)}</p>}
            {glbMeasured && (
              <div className="chip ok" style={{ alignSelf: "flex-start" }}>
                ✓ {t(L.measuredOk)}: {glbDims.w} × {glbDims.d} × {glbDims.h} m
              </div>
            )}

            <div className="asset-form-grid">
              <label className="field">
                <span>{t(L.assetName)}</span>
                <input
                  type="text"
                  value={glbName}
                  maxLength={60}
                  placeholder="Custom Lounge Chair"
                  disabled={locked || busy}
                  onChange={(e) => setGlbName(e.target.value)}
                />
              </label>
              <label className="field">
                <span>{t(L.dimW)}</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={6}
                  value={glbDims.w}
                  disabled={locked || busy}
                  onChange={(e) => setGlbDims((d) => ({ ...d, w: Number(e.target.value) || d.w }))}
                />
              </label>
              <label className="field">
                <span>{t(L.dimD)}</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={6}
                  value={glbDims.d}
                  disabled={locked || busy}
                  onChange={(e) => setGlbDims((d) => ({ ...d, d: Number(e.target.value) || d.d }))}
                />
              </label>
              <label className="field">
                <span>{t(L.dimH)}</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={6}
                  value={glbDims.h}
                  disabled={locked || busy}
                  onChange={(e) => setGlbDims((d) => ({ ...d, h: Number(e.target.value) || d.h }))}
                />
              </label>
              <label className="field">
                <span>{t(L.targetRoom)}</span>
                <select
                  value={roomId === "*" ? (fp.rooms[0]?.id ?? "") : roomId}
                  disabled={locked || busy}
                  onChange={(e) => setRoomId(e.target.value)}
                >
                  {fp.rooms.map((r) => (
                    <option key={r.id} value={r.id}>{r.name[lang]}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="asset-modal-foot">
              <span />
              <button
                type="button"
                className="btn-pill primary small"
                disabled={locked || busy || !glbFile || glbMeasuring}
                data-testid="glb-upload-submit"
                onClick={() => void handleUploadGlb()}
              >
                {busy ? t(L.uploading) : t(L.uploadPlaceGlb)}
              </button>
            </div>
          </div>
        )}

        {/* Saved custom assets library */}
        <div className="asset-library">
          <div className="row-between">
            <b className="small">{t(L.savedLibrary)}</b>
            <span className="muted tiny">{savedTextures.length + savedModels.length}</span>
          </div>
          {savedTextures.length + savedModels.length === 0 ? (
            <p className="muted tiny" style={{ margin: "6px 0 0" }}>{t(L.noAssetsYet)}</p>
          ) : (
            <ul className="asset-lib-list">
              {savedTextures.map((tex) => (
                <li key={tex.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={customAssetUrl(designId, tex.id)} alt={tex.name} className="asset-thumb" />
                  <div className="asset-lib-meta">
                    <b>{tex.name}</b>
                    <small>{tex.widthMm}×{tex.heightMm} mm · {tex.surface}</small>
                  </div>
                  <div className="asset-lib-btns">
                    <button type="button" className="btn-pill ghost small" disabled={locked || busy} onClick={() => void handleReapplyTexture(tex)}>
                      {t(L.applyAgain)}
                    </button>
                    <button type="button" className="btn-pill ghost small danger" disabled={locked || busy} onClick={() => void handleDeleteAsset(tex.id)}>
                      {t(L.remove)}
                    </button>
                  </div>
                </li>
              ))}
              {savedModels.map((mod) => (
                <li key={mod.id}>
                  <span className="asset-thumb glb"><Icon name="cube" size={16} /></span>
                  <div className="asset-lib-meta">
                    <b>{mod.name}</b>
                    <small>{mod.w}×{mod.d}×{mod.h} m · GLB</small>
                  </div>
                  <div className="asset-lib-btns">
                    <button
                      type="button"
                      className="btn-pill ghost small"
                      disabled={locked || busy}
                      onClick={async () => {
                        const target = roomId && roomId !== "*" ? roomId : (fp.rooms[0]?.id ?? "");
                        const ok = await props.onPlaceCustomGlb(mod.id, target);
                        if (ok) props.onClose();
                      }}
                    >
                      {t(L.placeAgain)}
                    </button>
                    <button type="button" className="btn-pill ghost small danger" disabled={locked || busy} onClick={() => void handleDeleteAsset(mod.id)}>
                      {t(L.remove)}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
