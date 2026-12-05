"use client";

// Item #160: True 3D Central AC Multi-Split (Indoor Units / 350×350 Hatches / Condensate / Clashes)
// + Whole-Home Fresh Air ERV (Mode / Airflow Sizing / Blue Supply & Orange Return Ducts / Beam-Crossing Nodes) Card.
import { tr } from "@/lib/home/electric/labels";
import { ERV_MODES, type ErvMode, type HvacPlan } from "@/lib/home/hvac/types";
import { AC_TYPES, type Floorplan, type Lang } from "@/lib/home/types";

type FocusTarget = { x: number; y?: number; z: number; distance?: number; label?: string; color?: string; radius?: number };

const ERV_MODE_LABELS: Record<ErvMode, { en: string; "zh-Hans": string; "zh-Hant": string; ja: string }> = {
  none: tr("No ERV", "无新风", "無新風", "換気なし"),
  ceiling_supply_return: tr("Ceiling Supply & Return (Central ERV)", "顶送顶回（中央管道 ERV）", "頂送頂回（中央 ERV）", "天井給排気（セントラルERV）"),
  floor_supply_ceiling_return: tr("Floor Supply / Ceiling Return (Flat Duct)", "地送顶回（扁管走地暖层）", "地送頂回（扁管）", "床吹出・天井排気（フラットダクト）"),
  wall_mounted: tr("Wall-Mounted ERV", "壁挂式新风", "掛牆式新風", "壁掛け熱交換換気"),
};

const AC_MODE_LABELS = {
  split: tr("Split Wall AC", "分体挂机", "分體掛機", "壁掛け個別"),
  multi: tr("Multi-Split Central AC", "多联机中央空调", "多聯機中央冷氣", "マルチ中央空調"),
  ducted: tr("Ducted Central AC", "风管机 / 隐藏中央空调", "風管機中央冷氣", "ダクト式中央空調"),
} as const;

export function MepHvacErvCard({
  fp,
  hvac,
  lang,
  showHvacOverlay,
  onToggleHvacOverlay,
  onMutateElectric,
  onFocusPoint,
}: {
  fp: Floorplan;
  hvac: HvacPlan;
  lang: Lang;
  showHvacOverlay?: boolean;
  onToggleHvacOverlay?: (next: boolean) => void;
  onMutateElectric: (patch: Record<string, unknown>) => void;
  onFocusPoint?: (target: FocusTarget | null) => void;
}) {
  const isEn = lang === "en";

  const handleSetAcType = (acType: (typeof AC_TYPES)[number]) => {
    onMutateElectric({ acType });
    if (acType !== "split") onToggleHvacOverlay?.(true);
  };

  const handleSetErvMode = (ervMode: ErvMode) => {
    onMutateElectric({
      hvac: {
        ervMode,
        ...(hvac.ceilingDropMm ? { ceilingDropMm: hvac.ceilingDropMm } : {}),
      },
    });
    if (ervMode !== "none") onToggleHvacOverlay?.(true);
  };

  const handleSetAirflow = (airflow: number) => {
    onMutateElectric({
      hvac: {
        ervMode: hvac.erv.mode,
        ervAirflowM3h: airflow,
        ceilingDropMm: hvac.ceilingDropMm,
      },
    });
  };

  const handleSetDropMm = (mm: number) => {
    onMutateElectric({
      hvac: {
        ervMode: hvac.erv.mode,
        ...(hvac.erv.airflowM3h ? { ervAirflowM3h: hvac.erv.airflowM3h } : {}),
        ceilingDropMm: mm,
      },
    });
  };

  return (
    <div className="soft-card elec-card mep-hvac-erv-card" data-testid="mep-hvac-erv-card">
      <div className="row-between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <h4 className="serif" style={{ margin: 0 }}>
            {tr("3D Central AC Multi-Split & Whole-Home Fresh Air ERV", "真 3D 中央空调多联机 + 全屋新风 ERV 系统", "3D 中央冷氣多聯機 + 全屋新風 ERV", "3D 中央空調・全館換気 ERV")[lang]}
          </h4>
          <p className="muted tiny" style={{ margin: "3px 0 0" }}>
            {isEn
              ? "Auto-sizes indoor AC units, 350×350 access hatches, blue supply & orange return ERV ducts, and flags cabinet/beam clashes in 3D."
              : "按面积匹配真实内机尺寸、渲染 350×350 检修口与冷凝水坡度管，并路由蓝/橙新风管与穿梁过梁器警示环。"}
          </p>
        </div>
        {onToggleHvacOverlay && (
          <button
            type="button"
            className={`btn-pill small${showHvacOverlay ? "" : " ghost"}`}
            aria-pressed={Boolean(showHvacOverlay)}
            data-testid="panel-hvac-3d-toggle"
            onClick={() => onToggleHvacOverlay(!showHvacOverlay)}
          >
            ❄️ {showHvacOverlay ? (isEn ? "HVAC 3D ON" : "空调新风 3D 已开") : (isEn ? "Show HVAC 3D" : "开启空调新风 3D 透视")}
          </button>
        )}
      </div>

      {/* 1. Central AC System & Ceiling Drop Controls */}
      <div className="mep-hvac-controls">
        <div className="mep-ctrl-group">
          <span className="muted tiny">{isEn ? "Air-con topology" : "空调系统形式"}</span>
          <div className="mep-mode-btns">
            {AC_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                className={`mep-mode-btn${hvac.acType === t ? " on" : ""}`}
                aria-pressed={hvac.acType === t}
                data-testid={`hvac-ac-type-${t}`}
                onClick={() => handleSetAcType(t)}
              >
                {AC_MODE_LABELS[t][lang]}
              </button>
            ))}
          </div>
        </div>

        <div className="mep-ctrl-group">
          <span className="muted tiny">{isEn ? "Whole-home ERV fresh air" : "全屋新风系统 (ERV)"}</span>
          <div className="mep-mode-btns">
            {ERV_MODES.map((m) => (
              <button
                key={m}
                type="button"
                className={`mep-mode-btn${hvac.erv.mode === m ? " on" : ""}`}
                aria-pressed={hvac.erv.mode === m}
                data-testid={`hvac-erv-mode-${m}`}
                onClick={() => handleSetErvMode(m)}
              >
                {ERV_MODE_LABELS[m][lang]}
              </button>
            ))}
          </div>
        </div>

        {(hvac.isCentralAc || hvac.erv.enabled) && (
          <div className="mep-hvac-tuning-row">
            <label className="mep-mini-field">
              <span>{isEn ? "Soffit drop (mm)" : "吊顶下吊高度 (mm)"}</span>
              <select value={hvac.ceilingDropMm} onChange={(e) => handleSetDropMm(Number(e.target.value))} data-testid="hvac-drop-select">
                {[240, 280, 300, 320, 350, 380].map((mm) => (
                  <option key={mm} value={mm}>{mm} mm {mm < 280 ? (isEn ? "(Tight!)" : "(偏紧)") : mm === 300 ? (isEn ? "(Std)" : "(标准)") : ""}</option>
                ))}
              </select>
            </label>
            {hvac.erv.enabled && (
              <label className="mep-mini-field">
                <span>
                  {isEn ? `ERV Airflow (Rec. ${hvac.erv.recommendedAirflowM3h})` : `新风风量（推荐 ${hvac.erv.recommendedAirflowM3h} m³/h）`}
                </span>
                <select value={hvac.erv.airflowM3h} onChange={(e) => handleSetAirflow(Number(e.target.value))} data-testid="hvac-erv-airflow">
                  {[150, 250, 350, 500].map((v) => (
                    <option key={v} value={v}>{v} m³/h {v === hvac.erv.recommendedAirflowM3h ? (isEn ? "★ Recommended" : "★ 按面积+人数推荐") : ""}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </div>

      {/* 2. Live HVAC & ERV KPI Strip */}
      <div className="mep-kpi-strip" style={{ marginTop: 10 }}>
        <div>
          <span>{isEn ? "Central AC" : "多联内机"}</span>
          <strong>{hvac.isCentralAc ? `${hvac.totals.acUnitCount}台 · ${hvac.totals.totalHp}P` : (isEn ? "Split" : "壁挂")}</strong>
        </div>
        <div>
          <span>{isEn ? "ERV Airflow" : "新风风量"}</span>
          <strong>{hvac.erv.enabled ? `${hvac.erv.airflowM3h} m³/h` : "—"}</strong>
        </div>
        <div>
          <span>{isEn ? "ERV Ducts" : "新风管路"}</span>
          <strong>{hvac.erv.enabled ? `${hvac.totals.ervDuctM} m` : "—"}</strong>
        </div>
        <div>
          <span>{isEn ? "Beam Nodes" : "穿梁过梁器"}</span>
          <strong style={{ color: hvac.totals.beamCrossings > 0 ? "#c2410c" : undefined }}>{hvac.totals.beamCrossings}</strong>
        </div>
      </div>

      {/* 3. Central AC Indoor Units Schedule */}
      {hvac.isCentralAc && hvac.acUnits.length > 0 && (
        <div className="mep-sub-block">
          <h5 className="mep-sub-title">{isEn ? "Central AC Indoor Units & 350×350 Access Hatches" : "中央空调室内机匹配与 350×350 检修口校核"}</h5>
          <div className="elec-table-wrap">
            <table className="elec-table">
              <thead>
                <tr>
                  <th>{isEn ? "Room" : "空间"}</th>
                  <th>{isEn ? "Capacity" : "冷量/匹数"}</th>
                  <th>{isEn ? "Chassis (mm)" : "内机尺寸"}</th>
                  <th>{isEn ? "350×350 Hatch" : "检修口状态"}</th>
                  <th>{isEn ? "Condensate" : "冷凝水"}</th>
                </tr>
              </thead>
              <tbody>
                {hvac.acUnits.map((u) => (
                  <tr
                    key={u.id}
                    className="mep-clickable-row"
                    onClick={() => {
                      onToggleHvacOverlay?.(true);
                      onFocusPoint?.({
                        x: u.accessHatch.center.x,
                        y: u.accessHatch.center.y,
                        z: u.accessHatch.center.z,
                        distance: 2.8,
                        label: `${u.roomName[lang]} · ${u.hp}P (${u.widthMm}×${u.depthMm}×${u.heightMm})`,
                        color: u.accessHatch.blocked ? "#EF4444" : "#10B981",
                        radius: 0.32,
                      });
                    }}
                  >
                    <td><strong>{u.roomName[lang]}</strong> <span className="muted tiny">{u.roomAreaM2}㎡</span></td>
                    <td>{u.hp}P · {u.coolingKw}kW</td>
                    <td className="mono">{u.widthMm}×{u.depthMm}×{u.heightMm}</td>
                    <td>
                      {u.accessHatch.blocked ? (
                        <span className="mep-tag clash">⛔ {isEn ? "Blocked!" : "被柜封死"}</span>
                      ) : (
                        <span className="mep-tag ok">✓ {isEn ? "Clear" : "可检修"}</span>
                      )}
                    </td>
                    <td>{u.condensateLengthM} m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. ERV Host & Beam-Crossing Summary */}
      {hvac.erv.enabled && hvac.erv.host && (
        <div className="mep-sub-block">
          <h5 className="mep-sub-title">
            {isEn
              ? `ERV Host (${hvac.erv.host.roomName.en}) · Outdoor Port Spacing ${hvac.erv.host.outdoorSpacingM}m`
              : `新风主机位（${hvac.erv.host.roomName[lang]}吊顶）· 室外进排风距 ${hvac.erv.host.outdoorSpacingM}m ${hvac.erv.host.outdoorSpacingOk ? "✓≥1.5m" : "⚠<1.5m"}`}
          </h5>
          <div className="mep-erv-legend tiny">
            <span><i style={{ background: "#0EA5E9" }} /> {isEn ? `Blue Supply (${hvac.erv.totals.supplyDuctM}m · ${hvac.erv.totals.supplyGrilles} grilles)` : `蓝色送风管（${hvac.erv.totals.supplyDuctM}m · ${hvac.erv.totals.supplyGrilles}风口）`}</span>
            <span><i style={{ background: "#FB923C" }} /> {isEn ? `Orange Return (${hvac.erv.totals.returnDuctM}m · ${hvac.erv.totals.returnGrilles} grilles)` : `浅橙回风管（${hvac.erv.totals.returnDuctM}m · ${hvac.erv.totals.returnGrilles}风口）`}</span>
            <span><i style={{ background: "#F97316" }} /> {isEn ? `Beam Nodes (${hvac.erv.beamCrossings.length})` : `穿梁/过梁器警示环（${hvac.erv.beamCrossings.length}处）`}</span>
          </div>
        </div>
      )}

      {/* 5. Hardcore HVAC & ERV Collisions / Beam-Crossing Warnings (Click to Fly 3D!) */}
      {hvac.collisions.length > 0 && (
        <div className="mep-sub-block" data-testid="hvac-collisions-list">
          <h5 className="mep-sub-title">
            {isEn ? `HVAC / ERV 3D Clash & Beam Checks (${hvac.collisions.length})` : `空调新风 3D 碰撞与穿梁校核（${hvac.collisions.length} 项）`}
          </h5>
          <ul className="mep-audit-list">
            {hvac.collisions.map((c) => (
              <li
                key={c.id}
                className={`mep-audit-item ${c.severity}`}
                onClick={() => {
                  onToggleHvacOverlay?.(true);
                  onFocusPoint?.({
                    x: c.at.x,
                    y: c.at.y,
                    z: c.at.z,
                    distance: 2.7,
                    label: c.title[lang],
                    color: c.severity === "risk" ? "#EF4444" : "#F97316",
                    radius: 0.3,
                  });
                }}
              >
                <div className="row-between" style={{ gap: 6, flexWrap: "wrap" }}>
                  <strong>{c.severity === "risk" ? "🔴 " : "🟠 "}{c.title[lang]}</strong>
                  <span className="mep-tag neutral">{c.roomName[lang]} · 3D 定位 →</span>
                </div>
                <p className="tiny muted" style={{ margin: "3px 0 0" }}>{c.detail[lang]}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
