"use client";

// 家具卖场尺码模拟器 · 浮动尺码面板（Modern Kujiale / Coohom 纯白卡片）。
// 点选任意一件家具即出现：市面常见尺码速选 + 自定义长宽高（cm）+ 房间匹配度与四向净距。
// 只读示范屋 / 演示模式下同样可用（本地实时预览），可编辑方案则通过 onResize 落库。
import { useEffect, useMemo, useState } from "react";
import { SIZE_LIMITS, isPresetActive, type FurnitureFitReport, type FurnitureSizePreset } from "@/lib/home/furnitureSizing";
import type { CatalogItem, Lang, Placement } from "@/lib/home/types";

const tr = (en: string, zh: string, hant: string, ja: string) => ({ en, "zh-Hans": zh, "zh-Hant": hant, ja });

const L = {
  title: tr("Furniture size simulator", "家具卖场尺码模拟器", "家具賣場尺碼模擬器", "家具サイズシミュレーター"),
  presets: tr("Common store sizes", "市面常见尺码速选", "市面常見尺碼速選", "一般的なサイズ"),
  custom: tr("Custom size (cm)", "自定义尺寸 (cm)", "自訂尺寸 (cm)", "カスタム寸法 (cm)"),
  length: tr("Length", "长", "長", "長さ"),
  width: tr("Width", "宽", "寬", "幅"),
  height: tr("Height", "高", "高", "高さ"),
  rotate: tr("Rotate 90°", "旋转 90°", "旋轉 90°", "90° 回転"),
  reset: tr("Original size", "恢复原尺", "恢復原尺", "標準に戻す"),
  close: tr("Close", "关闭", "關閉", "閉じる"),
  fit: tr("Room fit & clearances", "房间匹配度与四向净距", "房間匹配度與四向淨距", "部屋との適合・四方向クリアランス"),
  occupancy: tr("Room footprint", "占房间面积", "佔房間面積", "部屋面積比"),
  recommend: tr("Use best size for this room", "一键改用推荐尺码", "一鍵改用推薦尺碼", "推奨サイズを採用"),
  recommended: tr("Best fit", "推荐", "推薦", "推奨"),
  readOnly: tr("Preview only — clone this home to save", "仅预览 · 复制这套方案后可保存", "僅預覽 · 複製這套方案後可儲存", "プレビューのみ"),
  front: tr("Front", "前", "前", "前"),
  back: tr("Back", "后", "後", "後"),
  left: tr("Left", "左", "左", "左"),
  right: tr("Right", "右", "右", "右"),
  fitLabel: tr("Perfect fit", "完美匹配", "完美匹配", "ぴったり"),
  tightLabel: tr("A bit tight", "略显局促", "略顯局促", "やや窮屈"),
  conflictLabel: tr("Oversized / clash", "超尺碰撞", "超尺碰撞", "サイズ超過"),
  score: tr("pts", "分", "分", "点"),
  wall: tr("Wall", "墙体", "牆體", "壁"),
};

const SIDE_KEY = { front: "front", back: "back", left: "left", right: "right" } as const;

type Props = {
  item: CatalogItem;
  placement: Placement;
  report: FurnitureFitReport;
  presets: FurnitureSizePreset[];
  lang: Lang;
  /** 只读（示范屋 / 演示中）：只做本地预览，不落库 */
  locked: boolean;
  onResize: (size: { w: number; d: number; h: number } | null) => void;
  onRotate: () => void;
  onClose: () => void;
};

const cmOf = (m: number) => Math.round(m * 100);
const toM = (cm: number) => Math.round(cm) / 100;

export function FurnitureSizerPopover({ item, placement, report, presets, lang, locked, onResize, onRotate, onClose }: Props) {
  const t = (x: { en: string; "zh-Hans": string; "zh-Hant": string; ja: string }) => x[lang];
  const size = report.size;
  const [draft, setDraft] = useState({ w: String(cmOf(size.w)), d: String(cmOf(size.d)), h: String(cmOf(size.h)) });

  useEffect(() => {
    setDraft({ w: String(cmOf(size.w)), d: String(cmOf(size.d)), h: String(cmOf(size.h)) });
  }, [size.w, size.d, size.h]);

  const limits = useMemo(
    () => ({
      w: [cmOf(SIZE_LIMITS.minW), cmOf(SIZE_LIMITS.maxW)] as [number, number],
      d: [cmOf(SIZE_LIMITS.minD), cmOf(SIZE_LIMITS.maxD)] as [number, number],
      h: [cmOf(SIZE_LIMITS.minH), cmOf(SIZE_LIMITS.maxH)] as [number, number],
    }),
    [],
  );

  const apply = (axis: "w" | "d" | "h", cm: number) => {
    const [lo, hi] = limits[axis];
    const v = Math.min(hi, Math.max(lo, Math.round(cm)));
    if (!Number.isFinite(v)) return;
    onResize({ w: toM(axis === "w" ? v : cmOf(size.w)), d: toM(axis === "d" ? v : cmOf(size.d)), h: toM(axis === "h" ? v : cmOf(size.h)) });
  };

  const onNumber = (axis: "w" | "d" | "h", raw: string) => {
    setDraft((prev) => ({ ...prev, [axis]: raw }));
    const v = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(v)) return;
    const [lo, hi] = limits[axis];
    if (v < lo || v > hi) return; // 超出物理边界：等用户输完再夹紧
    apply(axis, v);
  };

  const onNumberBlur = (axis: "w" | "d" | "h") => {
    const v = Number(draft[axis]);
    const [lo, hi] = limits[axis];
    const next = Number.isFinite(v) && draft[axis].trim() !== "" ? Math.min(hi, Math.max(lo, Math.round(v))) : cmOf(size[axis]);
    setDraft((prev) => ({ ...prev, [axis]: String(next) }));
    if (next !== cmOf(size[axis])) apply(axis, next);
  };

  const statusLabel = report.status === "fit" ? t(L.fitLabel) : report.status === "tight" ? t(L.tightLabel) : t(L.conflictLabel);
  const badgeIcon = report.status === "fit" ? "🟢" : report.status === "tight" ? "🟡" : "🔴";
  const rec = report.recommendedPreset;
  const showRecommend = report.status !== "fit" && !!rec && !isPresetActive(rec, size);
  const isCustom = !!placement.customSize;

  return (
    <aside className="fsizer" data-testid="furniture-sizer-popover" data-fit-status={report.status} aria-label={t(L.title)}>
      <header className="fsizer-head">
        <div className="fsizer-head-main">
          <span className="fsizer-eyebrow">{t(L.title)}</span>
          <b className="fsizer-name" title={item.name[lang]}>{item.name[lang]}</b>
          <span className="fsizer-dims">
            {cmOf(size.w)} × {cmOf(size.d)} × {cmOf(size.h)} cm
          </span>
        </div>
        <button type="button" className="fsizer-x" onClick={onClose} aria-label={t(L.close)} title={t(L.close)}>×</button>
      </header>

      <div className="fsizer-badge-row">
        <span className={`fsizer-badge ${report.status}`} data-testid="fit-status-badge">
          <i aria-hidden="true">{badgeIcon}</i>
          {report.score} {t(L.score)} · {statusLabel}
        </span>
        <span className="fsizer-verdict">{report.verdict}</span>
      </div>

      <div className="fsizer-actions">
        <button type="button" className="fsizer-btn" disabled={locked} onClick={onRotate}>{t(L.rotate)}</button>
        <button type="button" className="fsizer-btn" disabled={locked || !isCustom} onClick={() => onResize(null)}>{t(L.reset)}</button>
      </div>

      {showRecommend && rec && (
        <button type="button" className="fsizer-recommend" data-testid="fit-recommend-btn" disabled={locked} onClick={() => onResize({ w: rec.w, d: rec.d, h: rec.h })}>
          ✨ {t(L.recommend)}（{cmOf(rec.w)}×{cmOf(rec.d)}cm）
        </button>
      )}

      <section className="fsizer-sec">
        <h4>{t(L.presets)}</h4>
        <div className="fsizer-presets">
          {presets.map((p, i) => {
            const active = isPresetActive(p, size);
            const isRec = !!rec && rec.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                className={`fsizer-preset${active ? " active" : ""}`}
                data-testid={`size-preset-${i}`}
                data-active={active ? "true" : undefined}
                disabled={locked}
                onClick={() => onResize({ w: p.w, d: p.d, h: p.h })}
              >
                <b>{p.label}</b>
                <small>{p.tag}</small>
                {isRec && <em>{t(L.recommended)}</em>}
              </button>
            );
          })}
        </div>
      </section>

      <section className="fsizer-sec">
        <h4>{t(L.custom)}</h4>
        {(["w", "d", "h"] as const).map((axis) => (
          <div className="fsizer-field" key={axis}>
            <label htmlFor={`fsizer-${axis}`}>{t(axis === "w" ? L.length : axis === "d" ? L.width : L.height)}</label>
            <input
              id={`fsizer-${axis}`}
              className="fsizer-range"
              type="range"
              disabled={locked}
              min={Math.max(30, limits[axis][0])}
              max={Math.min(400, limits[axis][1])}
              step={5}
              value={Math.min(Math.max(cmOf(size[axis]), Math.max(30, limits[axis][0])), Math.min(400, limits[axis][1]))}
              onChange={(e) => apply(axis, Number(e.target.value))}
              aria-label={`${t(axis === "w" ? L.length : axis === "d" ? L.width : L.height)} (cm)`}
            />
            <input
              className="fsizer-num"
              type="number"
              inputMode="numeric"
              data-testid={`size-input-${axis}`}
              disabled={locked}
              min={limits[axis][0]}
              max={limits[axis][1]}
              step={1}
              value={draft[axis]}
              onChange={(e) => onNumber(axis, e.target.value)}
              onBlur={() => onNumberBlur(axis)}
            />
          </div>
        ))}
      </section>

      <section className="fsizer-sec">
        <h4>{t(L.fit)}</h4>
        <div className="fsizer-clear">
          {report.clearances.map((c) => (
            <div className={`fsizer-chip ${c.status}`} key={c.side} data-testid={`clearance-${c.side}`}>
              <span className="fsizer-chip-side">{t(L[SIDE_KEY[c.side]])}</span>
              <b>{c.clearanceM < 0 ? `−${Math.abs(cmOf(c.clearanceM))}` : cmOf(c.clearanceM)}cm</b>
              <small title={c.blockedBy}>{c.blockedBy}</small>
            </div>
          ))}
        </div>
        <div className="fsizer-occ">
          <span>{t(L.occupancy)} · {report.roomName}</span>
          <b>{Math.round(report.roomAreaRatio)}%</b>
        </div>
        <div className="fsizer-occ-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, report.roomAreaRatio)}%` }} className={report.status} /></div>
        <ul className="fsizer-issues">
          {report.issues.map((s, i) => (
            <li key={i} className={report.status}>{s}</li>
          ))}
        </ul>
        {locked && <p className="fsizer-note">{t(L.readOnly)}</p>}
      </section>
    </aside>
  );
}
