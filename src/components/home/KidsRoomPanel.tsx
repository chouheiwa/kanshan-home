"use client";

// 成长型儿童房工作台抽屉：房间选择 + 0–6/6–12/12–18 三阶段时间轴演进 + 全风格适配与 5 套低饱和配色 + 6 项儿童安全 3D 飞镜体检 + 佛山源头工厂工艺预算联动。
import { tr } from "@/lib/home/electric/labels";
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

const STAGE_INDEX: Record<KidsStage, number> = { preschool: 0, primary: 1, teen: 2 };

const STATUS_TONE: Record<KidsSafetyStatus, "ok" | "warn" | "risk"> = {
  pass: "ok",
  warn: "warn",
  risk: "risk",
};

const L = {
  title: tr("Growable Kids' Room", "成长型儿童房", "成長型兒童房", "成長型子ども部屋"),
  subtitle: tr(
    "Zero-demolition 0–18y evolution · Full-style harmony · 6-point 3D safety",
    "0–18 岁零砸墙演进 · 全风格无缝适配 · 6 项儿童安全 3D 体检",
    "0–18 歲零砸牆演進 · 全風格無縫適配 · 6 項兒童安全 3D 體檢",
    "0〜18歳解体不要進化・全スタイル調和・6項目3D安全診断",
  ),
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

function SafetyScoreRing({ score, grade, lang }: { score: number; grade: string; lang: Lang }) {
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
        <b>{L.safetyTitle[lang]}</b>
        <span style={{ color: tone }}>{grade}</span>
      </div>
    </div>
  );
}

export function KidsRoomPanel({
  lang,
  rooms,
  settings,
  effectiveStyle,
  palette,
  safetyReport,
  factorySummary,
  activeSafetyId,
  previewOnly,
  busy,
  currency,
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
  settings: KidsRoomSettings;
  effectiveStyle: KidsStyleKey;
  palette: KidsRoomPalette;
  safetyReport: KidsSafetyReport;
  factorySummary: KidsRoomFactorySummary;
  activeSafetyId: string | null;
  previewOnly: boolean;
  busy?: boolean;
  currency: { code: string; perCny: number };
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
      {/* Header & Bedroom Selector */}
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
      </div>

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
    </div>
  );
}
