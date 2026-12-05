"use client";

// 成长型儿童房工作台抽屉：房间选择 + 0–6/6–12/12–18 三阶段时间轴演进 + 全风格适配与 5 套低饱和配色 + 6 项儿童安全 3D 飞镜体检 + 佛山源头工厂工艺预算联动。
import { useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import {
  AIR_METHOD_LABEL,
  AIR_TEST_METHODS,
  HCHO_KIDS_TARGET,
  HCHO_NATIONAL_LIMIT,
  TVOC_NATIONAL_LIMIT,
  type AirQualityRecord,
  type AirQualitySummary,
  type AirTestMethod,
  type RoomAirSummary,
} from "@/lib/home/airQuality";
import {
  ECO_MATERIAL_CATALOG,
  type EcoMaterialId,
  type WholeHomeSafetyCheck,
  type WholeHomeSafetyCheckId,
  type WholeHomeSafetyReport,
  type WholeHomeSafetyState,
} from "@/lib/home/wholeHomeChildSafety";
import {
  KIDS_STAGES,
  KIDS_STAGE_META,
  KIDS_STYLES,
  KIDS_STYLE_KEYS,
  KIDS_THEMES,
  KIDS_THEME_IDS,
  type KidsRoomFactorySummary,
  type KidsRoomPalette,
  type KidsRoomSettings,
  type KidsSafetyCheck,
  type KidsSafetyReport,
  type KidsSafetyStatus,
  type KidsStage,
  type KidsStyleKey,
  type KidsThemeId,
} from "@/lib/home/kidsRoom";
import type { Lang, Room } from "@/lib/home/types";
import { Icon } from "./ui";

export type KidsPanelSubTab = "kids_room" | "whole_safety" | "air_quality";

const STAGE_INDEX: Record<KidsStage, number> = { preschool: 0, primary: 1, teen: 2 };

const STATUS_TONE: Record<KidsSafetyStatus, "ok" | "warn" | "risk"> = {
  pass: "ok",
  warn: "warn",
  risk: "risk",
};

const L = {
  title: tr("Kids' Room, Safety & Eco Air", "儿童房与全屋适娃环保", "兒童房與全屋適娃環保", "子ども部屋・全館安全・空気測定"),
  subtitle: tr(
    "0–18y zero-demolition kids' room · Whole-home childproofing 3D audit · HCHO/TVOC air tracker",
    "0–18 岁零砸墙演进 · 全屋适娃安全 3D 飞镜体检 · 完工甲醛/TVOC 空气达标曲线",
    "0–18 歲零砸牆演進 · 全屋適娃安全 3D 飛鏡體檢 · 完工甲醛/TVOC 空氣監測",
    "0〜18歳解体不要進化・全館チャイルドセーフティ3D・竣工後HCHO/TVOC測定",
  ),
  tabKids: tr("Kids' Room", "成长儿童房", "成長兒童房", "子ども部屋"),
  tabWholeSafety: tr("Whole-Home Safety", "全屋适娃防护", "全屋適娃防護", "全館適児安全"),
  tabAir: tr("Eco Air (HCHO)", "环保空气监测", "環保空氣監測", "空気質・ホルム"),
  wholeSafetyTitle: tr("Whole-Home Child Safety 3D Audit", "全屋适娃安全防护 3D 飞镜体检", "全屋適娃安全防護 3D 飛鏡體檢", "全館チャイルドセーフティ3D診断"),
  ecoMatTitle: tr("Low-VOC Eco-Auxiliary Material Checklist", "低 VOC 环保辅材进场核对清单（实时联动评分）", "低 VOC 環保輔材核對清單", "低VOC環境配慮副資材チェック"),
  airTitle: tr("Post-Completion Air Quality (GB/T 18883-2022)", "完工环保空气监测（国标 GB/T 18883-2022）", "完工環保空氣監測（GB/T 18883-2022）", "竣工後室内空気質測定（GB/T 18883-2022）"),
  airOverlayToggle: tr("3D Air Heatmap Badges", "3D 空气热力标注", "3D 空氣熱力標註", "3D空気熱マップ表示"),
  safetyOverlayToggle: tr("3D Safety Pins", "3D 全屋安全标靶", "3D 全屋安全標靶", "3D安全マーカー"),
  decayCurveTitle: tr("Multi-Day Ventilation Decay Curve (HCHO mg/m³)", "多日通风甲醛衰减曲线（红线 0.08 国标 / 绿线 0.05 有娃）", "多日通風甲醛衰減曲線", "換気経過ホルムアルデヒド減衰曲線"),
  addAirRecord: tr("Log Room Air Test", "录入房间实测打卡", "錄入房間實測打卡", "部屋別測定値を記録"),
  demoAirBanner: tr("Pre-seeded ventilation decay sample (sign in to save your own readings)", "官方示范屋预置多日通风达标样例（只读预览，登录后可持久化保存自家实测记录）", "示範屋預置通風達標樣例（登入可持久化保存）", "デモ用換気データ表示中（ログインで自宅記録を保存可能）"),
  roomPick: tr("Target bedroom", "选择儿童房卧室", "選擇兒童房睡房", "対象寝室を選択"),
  enableCta: tr("Enable 3D Growable Kids' Room", "一键开启 3D 成长型儿童房", "一鍵開啟 3D 成長型兒童房", "3D成長型子ども部屋を有効化"),
  previewBadge: tr("Interactive 3D Preview", "官方示范屋 · 3D 演进预览", "官方示範屋 · 3D 演進預覽", "3Dプレビューモード"),
  cloneCta: tr("Sign in & Save to My Home", "登录克隆并保存到我的房屋", "登入複製並儲存到我的房屋", "ログインしてマイホームへ保存"),
  stageTitle: tr("3-Stage Growth Timeline", "三阶段一键演进时间轴", "三階段一鍵演進時間軸", "3段階ワンクリック成長タイムライン"),
  styleTitle: tr("Whole-Home Style Sync", "全屋风格适配", "全屋風格適配", "全館スタイル調和"),
  inheritStyle: tr("Follow Whole-Home", "跟随全屋风格", "跟隨全屋風格", "全館スタイル連動"),
  themeTitle: tr("5 Low-Saturation Growth Palettes", "5 套耐看低饱和成长配色", "5 套耐看低飽和成長配色", "5種の低彩度キッズ配色テーマ"),
  safetyTitle: tr("6-Point Child Safety 3D Audit", "6 项儿童专属安全 3D 飞镜体检", "6 項兒童專屬安全 3D 飛鏡體檢", "6項目チャイルドセーフティ3D診断"),
  safetyHint: tr("Tap any item to fly 3D camera & highlight", "点击任意条目，3D 相机平滑飞镜并高亮光环定位", "點擊任意條目，3D 相機平滑飛鏡並高亮光環定位", "項目タップで3Dカメラが該当箇所へズーム"),
  passTag: tr("Pass", "通过", "通過", "適合"),
  warnTag: tr("Tip", "提醒", "提醒", "注意"),
  riskTag: tr("Risk", "隐患", "隱患", "要対策"),
  flyTag: tr("3D Fly-to", "3D 飞镜", "3D 飛鏡", "3D確認"),
  factoryTitle: tr("Foshan Direct Factory Craft & Budget", "佛山源头工厂拆单工艺与预算", "佛山源頭工廠拆單工藝與預算", "仏山直結工場クラフト＆予算連動"),
  preservedWardrobe: tr("wardrobe(s) kept intact", "组原有通顶衣柜已原位保留", "組原有通頂衣櫃已原位保留", "点の既存クローゼットをそのまま維持"),
  stageSubtotal: tr("Kids' room furniture subtotal", "本阶段儿童房活动家具小计", "本階段兒童房活動傢俬小計", "当ステージ家具小計"),
  budgetSynced: tr("Synced live with whole-home budget", "已实时同步至全屋总预算与工厂拆单", "已即時同步至全屋總預算與工廠拆單", "全館予算・工場明細とリアルタイム同期"),
  askAi: tr("Ask Kanshan AI to customize kids' room", "让看山师傅按我家需求定制儿童房", "讓看山師傅按我家需求訂製兒童房", "看山AIに子ども部屋を相談"),
  wallSwatch: tr("Wall", "墙漆", "牆漆", "壁"),
  beddingSwatch: tr("Bedding", "床品", "床品", "寝具"),
  rugSwatch: tr("Mat/Rug", "爬行垫", "爬行墊", "マット"),
  woodSwatch: tr("Wood", "木饰面", "木飾面", "木部"),
  wardrobeSwatch: tr("Wardrobe", "衣柜门", "衣櫃門", "収納扉"),
};

function SafetyScoreRing({ score, grade, lang, title }: { score: number; grade: string; lang: Lang; title?: string }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const tone = score >= 90 ? "#059669" : score >= 75 ? "#2563EB" : score >= 60 ? "#D97706" : "#DC2626";
  return (
    <div className="kids-score-ring" data-testid="kids-safety-score">
      <svg width={76} height={76} viewBox="0 0 76 76" role="img" aria-label={`${score}/100`}>
        <circle cx={38} cy={38} r={r} fill="none" stroke="#EEF2F6" strokeWidth={6} />
        <circle
          cx={38}
          cy={38}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={6}
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`}
          transform="rotate(-90 38 38)"
          style={{ transition: "stroke-dasharray 500ms cubic-bezier(0.22, 1, 0.36, 1)" }}
        />
        <text x={38} y={37} textAnchor="middle" fontSize={20} fontWeight={700} fill="#111827">{score}</text>
        <text x={38} y={51} textAnchor="middle" fontSize={8.5} fill="#64748B">/ 100</text>
      </svg>
      <div className="kids-score-meta">
        <b>{title ?? L.safetyTitle[lang]}</b>
        <span style={{ color: tone }}>{grade}</span>
      </div>
    </div>
  );
}

function AirDecaySvgChart({ summary, lang }: { summary: AirQualitySummary; lang: Lang }) {
  const pts = summary.trend;
  const W = 340;
  const H = 152;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = Math.max(0.16, ...pts.map((p) => p.maxHcho + 0.02));
  const yOf = (v: number) => padT + plotH - (Math.min(maxVal, Math.max(0, v)) / maxVal) * plotH;
  const xOf = (idx: number) =>
    pts.length <= 1 ? padL + plotW / 2 : padL + (idx / (pts.length - 1)) * plotW;

  const avgPath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.avgHcho).toFixed(1)}`).join(" ");
  const maxPath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.maxHcho).toFixed(1)}`).join(" ");

  const yLimit = yOf(HCHO_NATIONAL_LIMIT);
  const yKids = yOf(HCHO_KIDS_TARGET);

  return (
    <svg
      className="air-decay-svg"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={L.decayCurveTitle[lang]}
      data-testid="air-decay-chart"
    >
      {/* Safe kids green band <= 0.05 */}
      <rect x={padL} y={yKids} width={plotW} height={padT + plotH - yKids} fill="#ECFDF5" />
      {/* Caution amber band 0.05 - 0.08 */}
      <rect x={padL} y={yLimit} width={plotW} height={Math.max(0, yKids - yLimit)} fill="#FFFBEB" />

      {/* Horizontal grid & threshold lines */}
      <line x1={padL} y1={yLimit} x2={W - padR} y2={yLimit} stroke="#DC2626" strokeWidth={1.2} strokeDasharray="4 3" />
      <text x={W - padR} y={yLimit - 3} textAnchor="end" fontSize={8.5} fontWeight={600} fill="#DC2626">
        {lang === "en" ? "GB 0.08" : "国标 0.08"}
      </text>

      <line x1={padL} y1={yKids} x2={W - padR} y2={yKids} stroke="#059669" strokeWidth={1.2} strokeDasharray="4 3" />
      <text x={W - padR} y={yKids - 3} textAnchor="end" fontSize={8.5} fontWeight={600} fill="#059669">
        {lang === "en" ? "Kids 0.05" : "有娃 0.05"}
      </text>

      {/* Y-axis ticks */}
      {[0, 0.05, 0.08, Number(maxVal.toFixed(2))].map((v, idx) => (
        <text key={idx} x={padL - 5} y={yOf(v) + 3} textAnchor="end" fontSize={8} fill="#64748B">
          {v.toFixed(2)}
        </text>
      ))}

      {/* Axes */}
      <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" strokeWidth={1} />
      <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="#CBD5E1" strokeWidth={1} />

      {/* Max HCHO dashed curve */}
      {pts.length >= 2 && (
        <path d={maxPath} fill="none" stroke="#F59E0B" strokeWidth={1.5} strokeDasharray="3 3" />
      )}
      {/* Average HCHO solid curve */}
      {pts.length >= 2 && (
        <path d={avgPath} fill="none" stroke="#2563EB" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      )}

      {/* Data points + X-axis date labels */}
      {pts.map((p, i) => {
        const cx = xOf(i);
        const cy = yOf(p.avgHcho);
        const dotColor = p.avgHcho > HCHO_NATIONAL_LIMIT ? "#DC2626" : p.avgHcho > HCHO_KIDS_TARGET ? "#D97706" : "#059669";
        return (
          <g key={p.date}>
            <circle cx={cx} cy={cy} r={3.6} fill={dotColor} stroke="#fff" strokeWidth={1.2} />
            <text x={cx} y={cy - 6} textAnchor="middle" fontSize={8} fontWeight={600} fill="#1E293B">
              {p.avgHcho.toFixed(3)}
            </text>
            <text x={cx} y={H - 8} textAnchor="middle" fontSize={8} fill="#64748B">
              {p.date.slice(5)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function KidsRoomPanel({
  lang,
  rooms,
  allRooms,
  settings,
  effectiveStyle,
  palette,
  safetyReport,
  factorySummary,
  activeSafetyId,
  previewOnly,
  busy,
  currency,
  subTab,
  onSubTabChange,
  wholeHomeSafetyState,
  wholeHomeSafetyReport,
  activeWholeSafetyId,
  showWholeSafetyBeacons,
  onToggleWholeSafetyBeacons,
  onSelectWholeSafetyCheck,
  onToggleEcoMaterial,
  onToggleWholeSafetyAck,
  airSummary,
  usingDemoAirSample,
  showAirOverlay,
  activeAirRoomId,
  onToggleAirOverlay,
  onSelectAirRoom,
  onAddAirRecord,
  onDeleteAirRecord,
  onSelectRoom,
  onEnable,
  onSelectStage,
  onSelectStyle,
  onSelectTheme,
  onSelectSafetyCheck,
  onCloneDemo,
  onAskAi,
  onBlockedAction,
}: {
  lang: Lang;
  rooms: Room[];
  allRooms?: Room[];
  settings: KidsRoomSettings;
  effectiveStyle: KidsStyleKey;
  palette: KidsRoomPalette;
  safetyReport: KidsSafetyReport;
  factorySummary: KidsRoomFactorySummary;
  activeSafetyId: string | null;
  previewOnly: boolean;
  busy?: boolean;
  currency: { code: string; perCny: number };
  subTab?: KidsPanelSubTab;
  onSubTabChange?: (tab: KidsPanelSubTab) => void;
  wholeHomeSafetyState?: WholeHomeSafetyState;
  wholeHomeSafetyReport?: WholeHomeSafetyReport | null;
  activeWholeSafetyId?: string | null;
  showWholeSafetyBeacons?: boolean;
  onToggleWholeSafetyBeacons?: (show: boolean) => void;
  onSelectWholeSafetyCheck?: (chk: WholeHomeSafetyCheck) => void;
  onToggleEcoMaterial?: (id: EcoMaterialId) => void;
  onToggleWholeSafetyAck?: (id: WholeHomeSafetyCheckId) => void;
  airSummary?: AirQualitySummary | null;
  usingDemoAirSample?: boolean;
  showAirOverlay?: boolean;
  activeAirRoomId?: string | null;
  onToggleAirOverlay?: (show: boolean) => void;
  onSelectAirRoom?: (room: RoomAirSummary) => void;
  onAddAirRecord?: (rec: Omit<AirQualityRecord, "id">) => void;
  onDeleteAirRecord?: (recordId: string) => void;
  onSelectRoom: (roomId: string) => void;
  onEnable: () => void;
  onSelectStage: (stage: KidsStage) => void;
  onSelectStyle: (style: KidsStyleKey | "inherit") => void;
  onSelectTheme: (theme: KidsThemeId) => void;
  onSelectSafetyCheck: (check: KidsSafetyCheck) => void;
  onCloneDemo?: () => void;
  onAskAi: () => void;
  onBlockedAction?: (actionLabel: string) => void;
}) {
  const [localSubTab, setLocalSubTab] = useState<KidsPanelSubTab>("kids_room");
  const activeSubTab = subTab ?? localSubTab;
  const setTab = (next: KidsPanelSubTab) => {
    setLocalSubTab(next);
    onSubTabChange?.(next);
  };

  // Air quality check-in form local state
  const airRoomOptions = (allRooms ?? rooms).filter((r) => r.kind !== "void" && r.kind !== "stairwell");
  const [airRoomId, setAirRoomId] = useState<string>(() => airRoomOptions[0]?.id ?? "");
  const [airDate, setAirDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [airMethod, setAirMethod] = useState<AirTestMethod>("cma_lab");
  const [airHcho, setAirHcho] = useState<string>("0.038");
  const [airTvoc, setAirTvoc] = useState<string>("0.24");
  const [airTemp, setAirTemp] = useState<string>("23.5");
  const [airHumidity, setAirHumidity] = useState<string>("52");
  const [airSealed, setAirSealed] = useState<boolean>(true);
  const [airNote, setAirNote] = useState<string>("");

  const stageMeta = KIDS_STAGE_META[settings.stage];
  const stageIdx = STAGE_INDEX[settings.stage];
  const fmtMoney = (cny: number) => {
    const local = Math.round(cny * currency.perCny);
    return currency.code === "CNY" ? `¥${cny.toLocaleString()}` : `${currency.code} ${local.toLocaleString()}`;
  };
  const statusLabel = (s: KidsSafetyStatus) =>
    s === "pass" ? L.passTag[lang] : s === "warn" ? L.warnTag[lang] : L.riskTag[lang];

  return (
    <div className="kids-panel" data-testid="kids-room-panel">
      {/* Header & 3-Mode Sub-Tab Bar */}
      <div className="soft-card kids-hero-card">
        <div className="kids-hero-top">
          <div>
            <h3 className="kids-title">{L.title[lang]}</h3>
            <p className="muted tiny kids-sub">{L.subtitle[lang]}</p>
          </div>
          {previewOnly && (
            <span className="kids-preview-badge" data-testid="kids-preview-badge">
              {L.previewBadge[lang]}
            </span>
          )}
        </div>

        {/* Item #161: 3-Mode Switcher (Kids' Room | Whole-Home Child Safety | Air Quality HCHO/TVOC) */}
        <div className="kids-subtabs" role="tablist" aria-label={L.title[lang]} data-testid="kids-subtabs">
          {(
            [
              ["kids_room", L.tabKids[lang]],
              ["whole_safety", L.tabWholeSafety[lang]],
              ["air_quality", L.tabAir[lang]],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeSubTab === id}
              className={`kids-subtab-btn${activeSubTab === id ? " active" : ""}`}
              data-testid={`kids-subtab-${id}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {activeSubTab === "kids_room" && (
          <>
            <div className="kids-section-label">{L.roomPick[lang]}</div>
            <div className="kids-room-pills" role="group" aria-label={L.roomPick[lang]}>
              {rooms.map((r) => {
                const active = r.id === settings.roomId;
                return (
                  <button
                    key={r.id}
                    type="button"
                    disabled={busy}
                    className={`kids-pill${active ? " active" : ""}`}
                    data-testid={`kids-room-pick-${r.id}`}
                    onClick={() => onSelectRoom(r.id)}
                  >
                    <span>{r.name[lang]}</span>
                    <em>{r.area.toFixed(1)}㎡</em>
                  </button>
                );
              })}
            </div>

            {!settings.enabled && (
              <button
                type="button"
                disabled={busy}
                className="btn-pill primary kids-enable-btn"
                data-testid="kids-enable-btn"
                onClick={onEnable}
              >
                <Icon name="spark" size={14} />
                <span>{L.enableCta[lang]}</span>
              </button>
            )}

            {previewOnly && settings.enabled && onCloneDemo && (
              <button
                type="button"
                className="btn-pill primary kids-clone-btn"
                data-testid="kids-clone-save-btn"
                onClick={onCloneDemo}
              >
                <Icon name="copy" size={14} />
                <span>{L.cloneCta[lang]}</span>
              </button>
            )}
          </>
        )}
      </div>

      {/* SUB-TAB 1: EXISTING GROWABLE KIDS' ROOM (100% preserved) */}
      {activeSubTab === "kids_room" && (
        <>

      {/* 3-Stage Growth Timeline */}
      <div className="soft-card kids-block">
        <div className="kids-block-head">
          <b>{L.stageTitle[lang]}</b>
          <span className="kids-age-badge">{stageMeta.ageRange[lang]} · {stageMeta.label[lang]}</span>
        </div>

        <div className="kids-timeline-track" aria-hidden="true">
          <div className="kids-timeline-fill" style={{ width: `${(stageIdx / 2) * 100}%` }} />
          {KIDS_STAGES.map((st, idx) => (
            <span key={st} className={`kids-timeline-dot${idx <= stageIdx ? " active" : ""}`} />
          ))}
        </div>

        <div className="kids-stage-grid" role="tablist" aria-label={L.stageTitle[lang]}>
          {KIDS_STAGES.map((st) => {
            const meta = KIDS_STAGE_META[st];
            const active = settings.stage === st && settings.enabled;
            return (
              <button
                key={st}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={busy}
                className={`kids-stage-btn${active ? " active" : ""}`}
                data-testid={`kids-stage-${st}`}
                onClick={() => onSelectStage(st)}
              >
                <strong>{meta.ageRange[lang]}</strong>
                <span>{meta.label[lang]}</span>
              </button>
            );
          })}
        </div>

        <ul className="kids-stage-bullets">
          {stageMeta.furnitureBullets.map((b, i) => (
            <li key={i}>{b[lang]}</li>
          ))}
        </ul>
        <p className="kids-keep-note">
          <Icon name="check" size={13} />
          <span>{stageMeta.keepNote[lang]}</span>
        </p>
      </div>

      {/* Style Adaptation + 5 Curated Low-Saturation Themes */}
      <div className="soft-card kids-block">
        <div className="kids-block-head">
          <b>{L.styleTitle[lang]}</b>
          <span className="muted tiny">{KIDS_STYLES[effectiveStyle].name[lang]}</span>
        </div>
        <div className="kids-style-pills" role="group" aria-label={L.styleTitle[lang]}>
          <button
            type="button"
            disabled={busy}
            className={`kids-style-chip${(!settings.styleOverride || settings.styleOverride === "inherit") ? " active" : ""}`}
            data-testid="kids-style-inherit"
            onClick={() => onSelectStyle("inherit")}
          >
            {L.inheritStyle[lang]}
          </button>
          {KIDS_STYLE_KEYS.map((sk) => {
            const active = settings.styleOverride === sk;
            return (
              <button
                key={sk}
                type="button"
                disabled={busy}
                className={`kids-style-chip${active ? " active" : ""}`}
                data-testid={`kids-style-${sk}`}
                onClick={() => onSelectStyle(sk)}
              >
                {KIDS_STYLES[sk].name[lang]}
              </button>
            );
          })}
        </div>

        <div className="kids-section-label" style={{ marginTop: 10 }}>{L.themeTitle[lang]}</div>
        <div className="kids-theme-list" role="group" aria-label={L.themeTitle[lang]}>
          {KIDS_THEME_IDS.map((tid) => {
            const tm = KIDS_THEMES[tid];
            const active = settings.kidsTheme === tid;
            return (
              <button
                key={tid}
                type="button"
                disabled={busy}
                className={`kids-theme-card${active ? " active" : ""}`}
                data-testid={`kids-theme-${tid}`}
                onClick={() => onSelectTheme(tid)}
              >
                <span className="kids-swatches" aria-hidden="true">
                  {tm.swatches.map((hex, idx) => (
                    <i key={idx} style={{ background: hex }} />
                  ))}
                </span>
                <span className="kids-theme-copy">
                  <strong>{tm.name[lang]}</strong>
                  <small>{tm.tagline[lang]}</small>
                </span>
              </button>
            );
          })}
        </div>

        {/* Live 3D Material Sync Preview Bar */}
        <div className="kids-mat-strip" data-testid="kids-palette-strip">
          {[
            [L.wallSwatch[lang], palette.wallColor],
            [L.beddingSwatch[lang], palette.beddingDuvet],
            [L.rugSwatch[lang], palette.rugColor],
            [L.woodSwatch[lang], palette.woodColor],
            [L.wardrobeSwatch[lang], palette.wardrobeDoorColor],
          ].map(([lbl, hex]) => (
            <span key={lbl} className="kids-mat-chip" title={`${lbl} ${hex}`}>
              <i style={{ background: hex }} />
              <em>{lbl}</em>
            </span>
          ))}
        </div>
      </div>

      {/* 6-Point Child Safety 3D Audit */}
      <div className="soft-card kids-block">
        <SafetyScoreRing
          score={safetyReport.score}
          grade={safetyReport.gradeLabel[lang]}
          lang={lang}
        />
        <div className="kids-safety-counters">
          <span className="kids-cnt ok"><i />{safetyReport.counts.pass} {L.passTag[lang]}</span>
          <span className="kids-cnt warn"><i />{safetyReport.counts.warn} {L.warnTag[lang]}</span>
          {safetyReport.counts.risk > 0 && (
            <span className="kids-cnt risk"><i />{safetyReport.counts.risk} {L.riskTag[lang]}</span>
          )}
        </div>
        <p className="muted tiny kids-safety-hint">{L.safetyHint[lang]}</p>

        <div className="kids-safety-list">
          {safetyReport.checks.map((chk) => {
            const active = activeSafetyId === chk.id;
            return (
              <button
                key={chk.id}
                type="button"
                className={`kids-safety-card st-${chk.status}${active ? " active" : ""}`}
                data-testid={`kids-safety-${chk.id}`}
                aria-pressed={active}
                onClick={() => onSelectSafetyCheck(chk)}
              >
                <div className="kids-safety-top">
                  <span className={`chip ${STATUS_TONE[chk.status]} kids-st-chip`}>
                    {statusLabel(chk.status)}
                  </span>
                  <strong>{chk.title[lang]}</strong>
                  <span className="kids-fly-pill">{L.flyTag[lang]}</span>
                </div>
                <p className="kids-safety-sum">{chk.summary[lang]}</p>
                <p className="kids-safety-detail muted tiny">{chk.detail[lang]}</p>
                <span className="kids-std-ref">{chk.standardRef}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Foshan Source Factory Craft & Budget Breakdown */}
      <div className="soft-card kids-block" data-testid="kids-factory-card">
        <div className="kids-block-head">
          <b>{L.factoryTitle[lang]}</b>
          <span className="kids-total-price">{fmtMoney(factorySummary.totalCny)}</span>
        </div>

        <div className="kids-craft-tags">
          {factorySummary.craftHighlights.map((tag) => (
            <span key={tag} className="kids-craft-pill">{tag}</span>
          ))}
        </div>

        {factorySummary.preservedWardrobeCount > 0 && (
          <p className="kids-wardrobe-ok muted tiny">
            ✓ {factorySummary.preservedWardrobeCount} {L.preservedWardrobe[lang]}
          </p>
        )}

        <div className="kids-bom-lines">
          {factorySummary.lines.map((line) => (
            <div key={line.uid} className="kids-bom-row">
              <div className="kids-bom-info">
                <strong>{line.name[lang]}</strong>
                <small>{line.sizeCm} · {line.city}</small>
              </div>
              <span className="kids-bom-price">{fmtMoney(line.priceCny)}</span>
            </div>
          ))}
        </div>

        <div className="kids-bom-foot">
          <span>{L.stageSubtotal[lang]}</span>
          <strong>{fmtMoney(factorySummary.totalCny)}</strong>
        </div>
        <p className="muted tiny" style={{ margin: "4px 0 0" }}>{L.budgetSynced[lang]}</p>
      </div>

      <button
        type="button"
        className="btn-pill primary kids-ask-ai"
        data-testid="kids-ask-ai-btn"
        disabled={busy || (previewOnly && !onBlockedAction)}
        onClick={() => {
          if (previewOnly && onBlockedAction) {
            onBlockedAction(L.askAi[lang]);
            return;
          }
          onAskAi();
        }}
      >
        <Icon name="chat" size={14} />
        <span>{L.askAi[lang]}</span>
      </button>
        </>
      )}

      {/* SUB-TAB 2: WHOLE-HOME CHILD SAFETY 3D AUDIT + LOW-VOC ECO-MATERIAL CHECKLIST */}
      {activeSubTab === "whole_safety" && wholeHomeSafetyReport && (
        <div className="kids-sub-stack" data-testid="whole-home-safety-panel">
          <div className="soft-card kids-block">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <SafetyScoreRing
                score={wholeHomeSafetyReport.score}
                grade={wholeHomeSafetyReport.gradeLabel[lang]}
                lang={lang}
                title={L.wholeSafetyTitle[lang]}
              />
              <button
                type="button"
                className={`btn-pill small ${showWholeSafetyBeacons ? "primary" : "ghost"}`}
                aria-pressed={Boolean(showWholeSafetyBeacons)}
                data-testid="toggle-3d-safety-beacons"
                onClick={() => onToggleWholeSafetyBeacons?.(!showWholeSafetyBeacons)}
              >
                📍 {L.safetyOverlayToggle[lang]}
              </button>
            </div>

            <div className="kids-safety-counters">
              <span className="kids-cnt ok"><i />{wholeHomeSafetyReport.counts.pass} {L.passTag[lang]}</span>
              <span className="kids-cnt warn"><i />{wholeHomeSafetyReport.counts.warn} {L.warnTag[lang]}</span>
              {wholeHomeSafetyReport.counts.risk > 0 && (
                <span className="kids-cnt risk"><i />{wholeHomeSafetyReport.counts.risk} {L.riskTag[lang]}</span>
              )}
              <span className="muted tiny" style={{ marginLeft: "auto" }}>
                {lang === "en" ? "Est. kit:" : "防护预估："}{fmtMoney(wholeHomeSafetyReport.totalEstimatedCny)}
              </span>
            </div>
            <p className="muted tiny kids-safety-hint">{L.safetyHint[lang]}</p>

            <div className="kids-safety-list">
              {wholeHomeSafetyReport.checks.map((chk) => {
                const active = activeWholeSafetyId === chk.id;
                return (
                  <div
                    key={chk.id}
                    className={`kids-safety-card st-${chk.status}${active ? " active" : ""}`}
                    data-testid={`whole-safety-${chk.id}`}
                  >
                    <button
                      type="button"
                      className="whole-safety-fly-btn"
                      onClick={() => onSelectWholeSafetyCheck?.(chk)}
                    >
                      <div className="kids-safety-top">
                        <span className={`chip ${STATUS_TONE[chk.status]} kids-st-chip`}>
                          {statusLabel(chk.status)}
                        </span>
                        <strong>{chk.title[lang]}</strong>
                        <span className="kids-fly-pill">{L.flyTag[lang]}</span>
                      </div>
                      <p className="kids-safety-sum">{chk.summary[lang]}</p>
                      <p className="kids-safety-detail muted tiny">{chk.detail[lang]}</p>
                    </button>
                    <div className="row-between" style={{ marginTop: 6 }}>
                      <span className="kids-std-ref">{chk.standardRef}</span>
                      {chk.id !== "eco_low_voc_materials" && (
                        <label className="tiny whole-safety-ack">
                          <input
                            type="checkbox"
                            checked={chk.acknowledged}
                            disabled={busy}
                            data-testid={`whole-safety-ack-${chk.id}`}
                            onChange={() => onToggleWholeSafetyAck?.(chk.id)}
                          />
                          <span>{lang === "en" ? "Installed" : "已落实"}</span>
                        </label>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 5-Item Low-VOC Eco-Auxiliary Material Verification Checklist */}
          <div className="soft-card kids-block" data-testid="eco-materials-card">
            <div className="kids-block-head">
              <b>{L.ecoMatTitle[lang]}</b>
              <span className="chip ok" data-testid="eco-material-score">
                {wholeHomeSafetyReport.ecoCheckedCount}/{wholeHomeSafetyReport.ecoTotalCount} · {wholeHomeSafetyReport.ecoMaterialScore}分
              </span>
            </div>
            <div className="eco-mat-list">
              {ECO_MATERIAL_CATALOG.map((item) => {
                const checked = Boolean(wholeHomeSafetyState?.ecoMaterialsChecked?.includes(item.id));
                return (
                  <label
                    key={item.id}
                    className={`eco-mat-row${checked ? " is-checked" : ""}`}
                    data-testid={`eco-mat-${item.id}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy}
                      onChange={() => onToggleEcoMaterial?.(item.id)}
                    />
                    <div className="eco-mat-copy">
                      <strong>{item.label[lang]}</strong>
                      <small className="eco-mat-spec">{item.spec[lang]}</small>
                      <small className="muted">{item.tip[lang]}</small>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: POST-COMPLETION AIR QUALITY (HCHO / TVOC) PER-ROOM TRACKER & VENTILATION DECAY CURVE */}
      {activeSubTab === "air_quality" && airSummary && (
        <div className="kids-sub-stack" data-testid="air-quality-panel">
          {/* Overall Status + 3D Air Heatmap Toggle */}
          <div className="soft-card kids-block">
            <div className="row-between" style={{ gap: 8 }}>
              <div>
                <b style={{ display: "block" }}>{L.airTitle[lang]}</b>
                <small className="muted">
                  {lang === "en"
                    ? `GB limit: HCHO ≤ ${HCHO_NATIONAL_LIMIT} (Kids ≤ ${HCHO_KIDS_TARGET}) · TVOC ≤ ${TVOC_NATIONAL_LIMIT} mg/m³`
                    : `国标限值：甲醛 ≤ ${HCHO_NATIONAL_LIMIT}（有娃目标 ≤ ${HCHO_KIDS_TARGET}）· TVOC ≤ ${TVOC_NATIONAL_LIMIT} mg/m³`}
                </small>
              </div>
              <button
                type="button"
                className={`btn-pill small ${showAirOverlay ? "primary" : "ghost"}`}
                aria-pressed={Boolean(showAirOverlay)}
                data-testid="toggle-3d-air-overlay"
                onClick={() => onToggleAirOverlay?.(!showAirOverlay)}
              >
                🌬️ {L.airOverlayToggle[lang]}
              </button>
            </div>

            {usingDemoAirSample && (
              <p className="air-demo-note tiny" data-testid="air-demo-banner">
                ✨ {L.demoAirBanner[lang]}
              </p>
            )}

            <div className={`air-verdict-banner st-${airSummary.overallStatus}`} data-testid="air-overall-verdict">
              <div>
                <strong>{airSummary.overallLabel[lang]}</strong>
                <small>
                  {lang === "en"
                    ? `${airSummary.passRooms} safe · ${airSummary.cautionRooms} caution · ${airSummary.failRooms} exceed${airSummary.estimatedExtraVentDays > 0 ? ` · Est. +${airSummary.estimatedExtraVentDays}d ventilation` : ""}`
                    : `${airSummary.passRooms} 间达标可入住 · ${airSummary.cautionRooms} 间临界继续通风 · ${airSummary.failRooms} 间超标禁住${airSummary.estimatedExtraVentDays > 0 ? ` · 建议再通风约 ${airSummary.estimatedExtraVentDays} 天` : ""}`}
                </small>
              </div>
              {airSummary.maxHchoMgM3 !== null && (
                <span className="air-max-pill">
                  Max {airSummary.maxHchoMgM3.toFixed(3)} mg/m³
                </span>
              )}
            </div>

            {/* SVG Multi-Day Ventilation Decay Curve */}
            {airSummary.trend.length > 0 && (
              <div className="air-chart-wrap">
                <div className="kids-section-label">{L.decayCurveTitle[lang]}</div>
                <AirDecaySvgChart summary={airSummary} lang={lang} />
              </div>
            )}
          </div>

          {/* Per-Room Status Cards (Click to Fly 3D Camera) */}
          <div className="soft-card kids-block" data-testid="air-rooms-card">
            <div className="kids-block-head">
              <b>{lang === "en" ? "Per-Room Status (Tap to Fly 3D)" : "分房间实测达标状态（点击 3D 定位）"}</b>
              <span className="muted tiny">{airSummary.records.length} {lang === "en" ? "logs" : "条记录"}</span>
            </div>
            <div className="air-room-list">
              {airSummary.rooms.map((rSum) => {
                const active = activeAirRoomId === rSum.roomId;
                const chipTone = rSum.status === "pass" ? "ok" : rSum.status === "caution" ? "warn" : rSum.status === "fail" ? "risk" : "";
                return (
                  <button
                    key={rSum.roomId}
                    type="button"
                    className={`air-room-card st-${rSum.status}${active ? " active" : ""}`}
                    data-testid={`air-room-card-${rSum.roomId}`}
                    onClick={() => onSelectAirRoom?.(rSum)}
                  >
                    <div className="row-between">
                      <strong>{rSum.roomName[lang]}</strong>
                      <span className={`chip ${chipTone}`}>{rSum.statusLabel[lang]}</span>
                    </div>
                    {rSum.latest ? (
                      <div className="air-room-metrics">
                        <span>HCHO <b>{rSum.latest.hchoMgM3.toFixed(3)}</b></span>
                        <span>TVOC <b>{rSum.latest.tvocMgM3.toFixed(2)}</b></span>
                        <span>{rSum.latest.tempC}°C / {rSum.latest.humidityPct}%</span>
                        <span>{rSum.latest.sealed12h ? (lang === "en" ? "12h sealed" : "密闭12h") : (lang === "en" ? "Unsealed" : "未密闭")}</span>
                      </div>
                    ) : (
                      <p className="muted tiny" style={{ margin: "4px 0 0" }}>{rSum.advisory[lang]}</p>
                    )}
                    {rSum.latest && (
                      <p className="muted tiny" style={{ margin: "4px 0 0" }}>{rSum.advisory[lang]}</p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Add New Room Air Measurement Check-in Form */}
          <div className="soft-card kids-block" data-testid="air-checkin-form">
            <div className="kids-block-head">
              <b>+ {L.addAirRecord[lang]}</b>
              <span className="muted tiny">GB/T 18883-2022</span>
            </div>
            <div className="air-form-grid">
              <label className="field">
                <span>{lang === "en" ? "Room" : "检测房间"}</span>
                <select
                  value={airRoomId || airRoomOptions[0]?.id || ""}
                  data-testid="air-input-room"
                  onChange={(e) => setAirRoomId(e.target.value)}
                >
                  {airRoomOptions.map((r) => (
                    <option key={r.id} value={r.id}>{r.name[lang]}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{lang === "en" ? "Date" : "检测日期"}</span>
                <input
                  type="date"
                  value={airDate}
                  data-testid="air-input-date"
                  onChange={(e) => setAirDate(e.target.value)}
                />
              </label>
              <label className="field">
                <span>{lang === "en" ? "Method" : "检测方式"}</span>
                <select
                  value={airMethod}
                  data-testid="air-input-method"
                  onChange={(e) => setAirMethod(e.target.value as AirTestMethod)}
                >
                  {AIR_TEST_METHODS.map((m) => (
                    <option key={m} value={m}>{AIR_METHOD_LABEL[m][lang]}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{lang === "en" ? "HCHO (mg/m³)" : "甲醛 (mg/m³)"}</span>
                <input
                  type="number"
                  step="0.005"
                  min={0}
                  max={2}
                  value={airHcho}
                  data-testid="air-input-hcho"
                  onChange={(e) => setAirHcho(e.target.value)}
                />
              </label>
              <label className="field">
                <span>{lang === "en" ? "TVOC (mg/m³)" : "TVOC (mg/m³)"}</span>
                <input
                  type="number"
                  step="0.02"
                  min={0}
                  max={5}
                  value={airTvoc}
                  data-testid="air-input-tvoc"
                  onChange={(e) => setAirTvoc(e.target.value)}
                />
              </label>
              <label className="field">
                <span>{lang === "en" ? "Temp (°C) / RH (%)" : "温度(°C) / 湿度(%)"}</span>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    type="number"
                    step="0.5"
                    min={5}
                    max={45}
                    value={airTemp}
                    style={{ width: "50%" }}
                    onChange={(e) => setAirTemp(e.target.value)}
                  />
                  <input
                    type="number"
                    step="1"
                    min={10}
                    max={95}
                    value={airHumidity}
                    style={{ width: "50%" }}
                    onChange={(e) => setAirHumidity(e.target.value)}
                  />
                </div>
              </label>
            </div>
            <label className="reno-checkbox-row" style={{ marginTop: 8 }}>
              <input
                type="checkbox"
                checked={airSealed}
                data-testid="air-input-sealed"
                onChange={(e) => setAirSealed(e.target.checked)}
              />
              <span>{lang === "en" ? "Room sealed for 12 hours before testing (GB/T 18883-2022)" : "检测前已按国标密闭门窗 12 小时"}</span>
            </label>
            <input
              type="text"
              className="air-note-input"
              placeholder={lang === "en" ? "Optional note (e.g. CMA report # / fan airing)" : "备注（如：CMA 报告编号 / 工业风扇散味第 45 天）"}
              value={airNote}
              onChange={(e) => setAirNote(e.target.value)}
            />
            <button
              type="button"
              className="btn-pill primary small"
              style={{ marginTop: 8, width: "100%", justifyContent: "center" }}
              disabled={busy}
              data-testid="air-submit-btn"
              onClick={() => {
                if (previewOnly && onBlockedAction) {
                  onBlockedAction(L.addAirRecord[lang]);
                  return;
                }
                const targetRoom = airRoomId || airRoomOptions[0]?.id;
                if (!targetRoom) return;
                onAddAirRecord?.({
                  roomId: targetRoom,
                  date: airDate,
                  method: airMethod,
                  hchoMgM3: Math.max(0, Number(airHcho) || 0),
                  tvocMgM3: Math.max(0, Number(airTvoc) || 0),
                  tempC: Number(airTemp) || 23.5,
                  humidityPct: Number(airHumidity) || 52,
                  sealed12h: airSealed,
                  ...(airNote.trim() ? { note: airNote.trim() } : {}),
                });
                setAirNote("");
              }}
            >
              + {L.addAirRecord[lang]}
            </button>

            {/* Recent check-in log list */}
            {airSummary.records.length > 0 && !usingDemoAirSample && (
              <div className="air-recent-logs">
                {airSummary.records.slice(-5).reverse().map((rec) => {
                  const rName = airRoomOptions.find((r) => r.id === rec.roomId)?.name[lang] ?? rec.roomId;
                  return (
                    <div key={rec.id} className="air-log-row">
                      <span className="tiny">
                        <b>{rec.date}</b> · {rName} · HCHO {rec.hchoMgM3.toFixed(3)} / TVOC {rec.tvocMgM3.toFixed(2)}
                      </span>
                      {!previewOnly && onDeleteAirRecord && (
                        <button
                          type="button"
                          className="btn-pill ghost small danger"
                          onClick={() => onDeleteAirRecord(rec.id)}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
