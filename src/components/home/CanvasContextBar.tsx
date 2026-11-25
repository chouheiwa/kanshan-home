"use client";

// Stage 9: Floating Coohom/Figma-style Direct Manipulation Context Bar ("点谁改谁").
// Appears at top-center of the 3D canvas whenever a furniture item, room floor, wall, or custom cabinet is selected.
import { tr } from "@/lib/home/electric/labels";
import { fmtArea, fmtDims, fmtRoomLen } from "@/lib/home/units";
import type { CabinetSpec } from "@/lib/home/cabinet/types";
import type { CatalogItem, I18n, Lang, Placement, Room, Units } from "@/lib/home/types";
import { Icon } from "./ui";

export type CanvasSelection =
  | { kind: "furniture"; uid: string }
  | { kind: "room"; roomId: string }
  | { kind: "wall"; wallIdx: number; roomId?: string; label: string; lenM: number }
  | { kind: "cabinet"; cabinetId: string };

const L = {
  rotate90: tr("Rotate 90°", "旋转 90°", "旋轉 90°", "90° 回転"),
  duplicate: tr("Duplicate", "复制", "複製", "複製"),
  swapVariant: tr("Swap style", "替换同款", "替換同款", "同カテゴリ切替"),
  delete: tr("Delete", "删除", "刪除", "削除"),
  close: tr("Close", "关闭", "關閉", "閉じる"),
  tilingSettings: tr("Tiling", "铺砖设置", "鋪磚設定", "タイル割付"),
  ceilingStyle: tr("Ceiling", "吊顶造型", "吊頂造型", "天井デザイン"),
  switchTheme: tr("Switch theme", "切换风格", "切換風格", "テーマ変更"),
  featureWall: tr("Feature wall", "背景墙造型", "背景牆造型", "アクセント壁"),
  openingsCfg: tr("Doors & windows", "门窗配置", "門窗配置", "窓・ドア設定"),
  editCabinet: tr("Edit cabinet", "编辑柜体", "編輯櫃體", "収納を編集"),
  customTexture: tr("Custom texture", "自定义贴图", "自訂貼圖", "カスタム貼付"),
  badgeFurniture: tr("Furniture", "家具", "傢俬", "家具"),
  badgeRoom: tr("Floor", "房间地面", "房間地面", "床・部屋"),
  badgeWall: tr("Wall", "墙面", "牆面", "壁面"),
  badgeCabinet: tr("Cabinet", "定制柜", "訂造櫃", "造作収納"),
  barLabel: tr("Selected element quick actions", "当前选中元素快捷操作", "目前選中元素快捷操作", "選択要素クイック操作"),
};

type Props = {
  selection: CanvasSelection;
  lang: Lang;
  units: Units;
  locked: boolean;
  placement?: Placement;
  catalogItem?: CatalogItem;
  canSwapVariant?: boolean;
  room?: Room;
  cabinet?: CabinetSpec;
  onClose: () => void;
  // Furniture actions
  onRotateFurniture: (uid: string) => void;
  onDuplicateFurniture: (uid: string) => void;
  onSwapFurniture: (uid: string) => void;
  onDeleteFurniture: (uid: string) => void;
  // Room actions
  onOpenRoomTiling: (roomId: string) => void;
  onOpenRoomCeiling: (roomId: string) => void;
  onOpenStyleThemes: () => void;
  onOpenAssetUpload?: (surface: "floor" | "wall", roomId?: string) => void;
  // Wall actions
  onOpenFeatureWall: (roomId?: string) => void;
  onOpenOpenings: () => void;
  // Cabinet actions
  onEditCabinet: (cabinetId: string) => void;
  onStepCabinetWidth: (cabinetId: string, deltaMm: number) => void;
};

export function CanvasContextBar(props: Props) {
  const { selection, lang, units, locked } = props;
  const t = (x: I18n) => x[lang];

  if (selection.kind === "furniture") {
    const it = props.catalogItem;
    const p = props.placement;
    if (!it || !p) return null;
    return (
      <div
        className="ctx-bar"
        role="toolbar"
        aria-label={t(L.barLabel)}
        data-testid="canvas-context-bar"
        data-selection-kind="furniture"
      >
        <div className="ctx-bar-info">
          <span className="ctx-bar-tag">{t(L.badgeFurniture)}</span>
          <b className="ctx-bar-title">{it.name[lang]}</b>
          <small className="ctx-bar-meta">{fmtDims([it.w, it.d, it.h], units)} · {p.rot}°</small>
        </div>
        <span className="ctx-bar-sep" aria-hidden="true" />
        <div className="ctx-bar-actions">
          <button
            type="button"
            className="ctx-btn"
            disabled={locked}
            data-testid="ctx-rotate"
            onClick={() => props.onRotateFurniture(p.uid)}
          >
            ↻ {t(L.rotate90)}
          </button>
          <button
            type="button"
            className="ctx-btn"
            disabled={locked}
            data-testid="ctx-duplicate"
            onClick={() => props.onDuplicateFurniture(p.uid)}
          >
            <Icon name="copy" size={13} /> {t(L.duplicate)}
          </button>
          <button
            type="button"
            className="ctx-btn"
            disabled={locked || !props.canSwapVariant}
            data-testid="ctx-swap"
            onClick={() => props.onSwapFurniture(p.uid)}
          >
            ⇄ {t(L.swapVariant)}
          </button>
          <button
            type="button"
            className="ctx-btn danger"
            disabled={locked}
            data-testid="ctx-delete"
            onClick={() => props.onDeleteFurniture(p.uid)}
          >
            ✕ {t(L.delete)}
          </button>
          <button
            type="button"
            className="ctx-btn close"
            aria-label={t(L.close)}
            title={t(L.close)}
            data-testid="ctx-close"
            onClick={props.onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>
    );
  }

  if (selection.kind === "room") {
    const room = props.room;
    if (!room) return null;
    return (
      <div
        className="ctx-bar"
        role="toolbar"
        aria-label={t(L.barLabel)}
        data-testid="canvas-context-bar"
        data-selection-kind="room"
      >
        <div className="ctx-bar-info">
          <span className="ctx-bar-tag">{t(L.badgeRoom)}</span>
          <b className="ctx-bar-title">{room.name[lang]}</b>
          <small className="ctx-bar-meta">{fmtArea(room.area, units)}</small>
        </div>
        <span className="ctx-bar-sep" aria-hidden="true" />
        <div className="ctx-bar-actions">
          <button
            type="button"
            className="ctx-btn primary"
            data-testid="ctx-room-tiling"
            onClick={() => props.onOpenRoomTiling(room.id)}
          >
            <Icon name="layers" size={13} /> {t(L.tilingSettings)}
          </button>
          <button
            type="button"
            className="ctx-btn"
            data-testid="ctx-room-ceiling"
            onClick={() => props.onOpenRoomCeiling(room.id)}
          >
            {t(L.ceilingStyle)}
          </button>
          <button
            type="button"
            className="ctx-btn"
            data-testid="ctx-room-theme"
            onClick={props.onOpenStyleThemes}
          >
            <Icon name="palette" size={13} /> {t(L.switchTheme)}
          </button>
          {props.onOpenAssetUpload && !locked && (
            <button
              type="button"
              className="ctx-btn"
              data-testid="ctx-room-texture"
              onClick={() => props.onOpenAssetUpload?.("floor", room.id)}
            >
              <Icon name="upload" size={13} /> {t(L.customTexture)}
            </button>
          )}
          <button
            type="button"
            className="ctx-btn close"
            aria-label={t(L.close)}
            title={t(L.close)}
            data-testid="ctx-close"
            onClick={props.onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>
    );
  }

  if (selection.kind === "wall") {
    return (
      <div
        className="ctx-bar"
        role="toolbar"
        aria-label={t(L.barLabel)}
        data-testid="canvas-context-bar"
        data-selection-kind="wall"
      >
        <div className="ctx-bar-info">
          <span className="ctx-bar-tag">{t(L.badgeWall)}</span>
          <b className="ctx-bar-title">{selection.label}</b>
          <small className="ctx-bar-meta">{fmtRoomLen(selection.lenM, units)}</small>
        </div>
        <span className="ctx-bar-sep" aria-hidden="true" />
        <div className="ctx-bar-actions">
          <button
            type="button"
            className="ctx-btn primary"
            data-testid="ctx-wall-feature"
            onClick={() => props.onOpenFeatureWall(selection.roomId)}
          >
            {t(L.featureWall)}
          </button>
          <button
            type="button"
            className="ctx-btn"
            data-testid="ctx-wall-openings"
            onClick={props.onOpenOpenings}
          >
            <Icon name="door" size={13} /> {t(L.openingsCfg)}
          </button>
          {props.onOpenAssetUpload && !locked && (
            <button
              type="button"
              className="ctx-btn"
              data-testid="ctx-wall-texture"
              onClick={() => props.onOpenAssetUpload?.("wall", selection.roomId ?? "*")}
            >
              <Icon name="upload" size={13} /> {t(L.customTexture)}
            </button>
          )}
          <button
            type="button"
            className="ctx-btn close"
            aria-label={t(L.close)}
            title={t(L.close)}
            data-testid="ctx-close"
            onClick={props.onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>
    );
  }

  // Cabinet selection
  const cab = props.cabinet;
  if (!cab) return null;
  const cabDims = fmtDims([cab.widthMm / 1000, cab.depthMm / 1000, cab.heightMm / 1000], units);
  return (
    <div
      className="ctx-bar"
      role="toolbar"
      aria-label={t(L.barLabel)}
      data-testid="canvas-context-bar"
      data-selection-kind="cabinet"
    >
      <div className="ctx-bar-info">
        <span className="ctx-bar-tag">{t(L.badgeCabinet)}</span>
        <b className="ctx-bar-title">{cab.name || cab.kind}</b>
        <small className="ctx-bar-meta">{cabDims}</small>
      </div>
      <span className="ctx-bar-sep" aria-hidden="true" />
      <div className="ctx-bar-actions">
        <button
          type="button"
          className="ctx-btn primary"
          data-testid="ctx-cab-edit"
          onClick={() => props.onEditCabinet(cab.id)}
        >
          <Icon name="cabinet" size={13} /> {t(L.editCabinet)}
        </button>
        <button
          type="button"
          className="ctx-btn"
          disabled={locked || cab.widthMm <= 400}
          data-testid="ctx-cab-shrink"
          onClick={() => props.onStepCabinetWidth(cab.id, -200)}
        >
          -20cm
        </button>
        <button
          type="button"
          className="ctx-btn"
          disabled={locked || cab.widthMm >= 4800}
          data-testid="ctx-cab-grow"
          onClick={() => props.onStepCabinetWidth(cab.id, 200)}
        >
          +20cm
        </button>
        <button
          type="button"
          className="ctx-btn close"
          aria-label={t(L.close)}
          title={t(L.close)}
          data-testid="ctx-close"
          onClick={props.onClose}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
    </div>
  );
}
