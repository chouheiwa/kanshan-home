"use client";

// Item #165: 3D 宠物友好型家装面板（Coohom 现代风 · 插电 ⚡ / 非插电双模式 + 水电 MEP 强联动 + 6 项 3D 飞镜体检）
import type { ElecPoint } from "@/lib/home/electric/fixtures";
import { DEVICE_LABEL, tr } from "@/lib/home/electric/labels";
import type {
  LitterBoxLocation,
  PetAuditCheck,
  PetAuditReport,
  PetHomeSettings,
  PetType,
} from "@/lib/home/petHome";
import { recommendedLitterBoxCount } from "@/lib/home/petHome";
import type { I18n, Lang } from "@/lib/home/types";
import { Icon } from "./ui";

const PET_SOCKET_DEVICES = new Set(["pet_litter_socket", "pet_feed_socket", "pet_dryer_socket"]);

const L = {
  scoreTitle: tr("Pet-Friendly Score", "宠友空间指数", "寵友空間指數", "ペット適性スコア"),
  sepLabel: tr("Feed↔Litter", "食水↔如厕", "食水↔如廁", "給餌↔トイレ"),
  socketLabel: tr("Pet Outlets", "宠物插座", "寵物插座", "ペット電源"),
  boxLabel: tr("Litter N+1", "建议盆数", "建議盆數", "推奨トイレ数"),
  profileTitle: tr("Pet Profile & Dual-Mode Power", "宠物档案与插电 / 非插电双模式", "寵物檔案與插電 / 非插電雙模式", "ペット情報＆電源あり・なし切替"),
  petType: tr("Pet Type", "养宠类型", "養寵類型", "ペット種別"),
  cat: tr("Cat", "猫咪", "貓咪", "猫"),
  dog: tr("Dog", "狗狗", "狗狗", "犬"),
  both: tr("Cat + Dog", "猫狗双全", "貓狗雙全", "猫＋犬"),
  petCount: tr("Count", "数量", "數量", "頭数"),
  hasKids: tr("Kids + Pets Coexistence Mode", "有娃 + 有宠双家庭共存体检", "有娃 + 有寵雙家庭共存體檢", "子ども＋ペット共存チェック"),
  hasKidsSub: tr("Enforce litter-to-nursery isolation & baby gates", "强制核验猫砂盆远离儿童房/爬行垫与防误食", "強制核驗貓砂盆遠離兒童房與爬行墊", "キッズ空間からのトイレ隔離とゲート検証"),
  presetPowered: tr("⚡ All Smart Powered", "⚡ 全智能插电版", "⚡ 全智能插電版", "⚡ スマート電源版"),
  presetUnpowered: tr("Classic Unpowered", "非插电经典版", "非插電經典版", "非電源クラシック版"),
  powered: tr("⚡ Powered", "⚡ 插电版", "⚡ 插電版", "⚡ 電源あり"),
  unpowered: tr("Unpowered", "非插电版", "非插電版", "非電源"),
  litterTitle: tr("Litter Box", "猫砂盆", "貓砂盆", "猫トイレ"),
  litterLoc: tr("Zone", "摆放区", "擺放區", "配置場所"),
  waterTitle: tr("Water Station", "饮水设施", "飲水設施", "給水設備"),
  feederTitle: tr("Feeding Station", "喂食设施", "餵食設施", "給餌設備"),
  catTree: tr("Oak Cat Tree & Space Capsule", "实木猫爬架 / 太空舱", "實木貓爬架 / 太空艙", "無垢キャットタワー＆宇宙船"),
  dryerPurifier: tr("Pet Dryer Box / Fur HEPA Purifier ⚡", "宠物烘干箱 / 除毛空气净化器 ⚡", "寵物烘乾箱 / 除毛淨化器 ⚡", "ペット乾燥箱・除毛空気清浄機 ⚡"),
  pawWash: tr("Entry / Balcony Paw-Wash Zone", "玄关 / 阳台洗爪与牵引绳区", "玄關 / 露台洗爪區", "玄関・バルコニー足洗い場"),
  applyBtn: tr("Apply 3D Pet Layout & MEP Sync", "一键 3D 科学落位 & 水电联动", "一鍵 3D 科學落位 & 水電聯動", "ワンクリック3D配置＆MEP連動"),
  saveBtn: tr("Save Pet Plan to My Home", "保存宠物方案至我的房屋", "儲存寵物方案至我的房屋", "ペットプランを保存"),
  mepTitle: tr("Live MEP Electrical Linkage", "水电 MEP 强联动预览", "水電 MEP 強聯動預覽", "電気MEP連動プレビュー"),
  xrayBtn: tr("3D MEP X-Ray", "3D 水电透视", "3D 水電透視", "3D配線透視"),
  handoverBtn: tr("Handover Sheet", "查看水电交底表", "查看水電交底表", "施工引継表"),
  zeroMepBanner: tr(
    "Unpowered Mode: Zero redundant pet outlets generated · Zero cord-chewing shock risk.",
    "非插电经典模式：水电引擎已自动免除冗余宠物插座，零咬线触电风险！",
    "非插電模式：水電引擎已自動免除冗餘插座，零咬線觸電風險！",
    "非電源モード：不要なペット用コンセントを自動除外済・感電リスクゼロ。",
  ),
  auditTitle: tr("6-Point 3D Fly-To Pet & Kid-Pet Audit", "6 项宠物友好 & 童宠共存 3D 飞镜体检", "6 項寵物友好 & 童寵共存 3D 飛鏡體檢", "6項目 ペット＆子ども共存 3Dフライト診断"),
  beaconsLabel: tr("3D Beacons", "3D 脉冲标靶", "3D 脈衝標靶", "3Dマーカー"),
  askAi: tr("Ask Kanshan AI Pet Planner", "问看山 AI 规划宠友水电与动线", "問看山 AI 規劃寵友水電與動線", "AIにペット動線・配線を相談"),
  previewHint: tr(
    "Public showroom preview: toggle Powered ⚡ / Unpowered & 3D fly-to freely; save prompts sign-in / clone.",
    "公开示范屋可自由体验插电⇄非插电实时水电对比与 3D 飞镜体检，保存落盘时引导登录。",
    "示範屋可自由體驗插電⇄非插電實時對比與 3D 飛鏡體檢，儲存時引導登入。",
    "公開デモで電源あり⇄なし切替と3D診断を自由に体験可能（保存時にログイン案内）。",
  ),
  passTag: tr("Pass", "达标", "達標", "合格"),
  warnTag: tr("Tips", "建议", "建議", "推奨"),
  riskTag: tr("Alert", "告警", "告警", "警告"),
  clickFlyHint: tr("Click any check to fly 3D camera", "点击任意条目立即 3D 飞镜定位", "點擊條目立即 3D 飛鏡定位", "項目クリックで3Dカメラ移動"),
};

const LOC_LABELS: Record<LitterBoxLocation, I18n> = {
  balcony: tr("Balcony", "通风阳台", "通風露台", "バルコニー"),
  bathroom: tr("Dry Bath", "次卫干区", "次衛乾區", "洗面乾区"),
  cabinet_embedded: tr("Litter Cab", "嵌入式猫砂柜", "嵌入式貓砂櫃", "ビルトイン収納"),
  living: tr("Living", "客厅角落", "客廳角落", "リビング端"),
  hallway: tr("Hallway", "玄关/过道", "玄關/走廊", "玄関・廊下"),
};

function ScoreRing({ score, grade, lang }: { score: number; grade: string; lang: Lang }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const tone = score >= 85 ? "#059669" : score >= 70 ? "#0EA5E9" : score >= 55 ? "#D97706" : "#DC2626";
  return (
    <div className="pet-score-ring" data-testid="pet-audit-score">
      <svg width={76} height={76} viewBox="0 0 76 76" role="img" aria-label={`${L.scoreTitle[lang]} ${score}/100`}>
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
          style={{ transition: "stroke-dasharray 500ms ease, stroke 300ms ease" }}
        />
        <text x={38} y={37} textAnchor="middle" fontSize={20} fontWeight={700} fill="#111827">{score}</text>
        <text x={38} y={50} textAnchor="middle" fontSize={8.5} fill="#64748B">/ 100</text>
      </svg>
      <div className="pet-score-meta">
        <b>{L.scoreTitle[lang]}</b>
        <span style={{ color: tone }}>{grade}</span>
      </div>
    </div>
  );
}

export type PetHomePanelProps = {
  lang: Lang;
  settings: PetHomeSettings;
  report: PetAuditReport;
  elecPoints: ElecPoint[];
  xrayActive: boolean;
  showBeacons: boolean;
  activeCheckId: string | null;
  previewOnly?: boolean;
  busy?: boolean;
  onUpdateSettings: (patch: Partial<PetHomeSettings>, opts?: { relayout?: boolean }) => void;
  onApplyLayout: () => void;
  onToggleXray: (v: boolean) => void;
  onToggleBeacons: (v: boolean) => void;
  onSelectCheck: (chk: PetAuditCheck) => void;
  onSelectSocket: (pt: ElecPoint) => void;
  onOpenMepHandover: () => void;
  onSaveOrAuth?: () => void;
  onAskAi: () => void;
};

export function PetHomePanel({
  lang,
  settings,
  report,
  elecPoints,
  xrayActive,
  showBeacons,
  activeCheckId,
  previewOnly,
  busy,
  onUpdateSettings,
  onApplyLayout,
  onToggleXray,
  onToggleBeacons,
  onSelectCheck,
  onSelectSocket,
  onOpenMepHandover,
  onSaveOrAuth,
  onAskAi,
}: PetHomePanelProps) {
  const petSockets = elecPoints.filter((p) => PET_SOCKET_DEVICES.has(p.device));
  const recBoxes = recommendedLitterBoxCount(settings);
  const allUnpowered =
    !settings.petDryerOrPurifier &&
    (!settings.litterBox.enabled || !settings.litterBox.powered) &&
    (!settings.waterFountain.enabled || !settings.waterFountain.powered) &&
    (!settings.autoFeeder.enabled || !settings.autoFeeder.powered);

  const sepText =
    report.litterToFeedDistanceM !== null
      ? `${report.litterToFeedDistanceM.toFixed(2)}m`
      : settings.petType === "dog" && !settings.litterBox.enabled
        ? "—"
        : lang === "en"
          ? "Pending"
          : "待落位";
  const sepTone =
    report.litterToFeedDistanceM !== null
      ? report.litterToFeedDistanceM < 1.5
        ? "risk"
        : "ok"
      : "muted";

  const statusTag = (st: PetAuditCheck["status"]) =>
    st === "pass" ? L.passTag[lang] : st === "warn" ? L.warnTag[lang] : L.riskTag[lang];

  return (
    <div className="pet-panel" data-testid="pet-home-panel">
      {/* 1. Header KPI & Score Summary */}
      <div className="soft-card pet-head-card">
        <div className="pet-head-top">
          <ScoreRing score={report.score} grade={report.gradeLabel[lang]} lang={lang} />
          <div className="pet-kpi-grid">
            <div className={`pet-kpi-pill tone-${sepTone}`} data-testid="pet-kpi-distance">
              <span>{L.sepLabel[lang]}</span>
              <b>{sepText}</b>
            </div>
            <div className={`pet-kpi-pill ${petSockets.length > 0 ? "tone-bolt" : "tone-ok"}`} data-testid="pet-kpi-sockets">
              <span>{L.socketLabel[lang]}</span>
              <b>{petSockets.length > 0 ? `⚡ ${petSockets.length}` : "0"}</b>
            </div>
            {recBoxes > 0 && (
              <div className="pet-kpi-pill" data-testid="pet-kpi-litter-count">
                <span>{L.boxLabel[lang]}</span>
                <b>N+1 = {recBoxes}</b>
              </div>
            )}
          </div>
        </div>

        {/* Dual-mode quick preset strip */}
        <div className="pet-preset-row">
          <button
            type="button"
            className={`pet-preset-btn${!allUnpowered ? " active" : ""}`}
            data-testid="pet-preset-powered"
            disabled={busy}
            onClick={() =>
              onUpdateSettings(
                {
                  enabled: true,
                  litterBox: { ...settings.litterBox, enabled: settings.petType !== "dog" ? true : settings.litterBox.enabled, powered: true },
                  waterFountain: { enabled: true, powered: true },
                  autoFeeder: { enabled: true, powered: true },
                },
                { relayout: true },
              )
            }
          >
            {L.presetPowered[lang]}
          </button>
          <button
            type="button"
            className={`pet-preset-btn${allUnpowered ? " active" : ""}`}
            data-testid="pet-preset-unpowered"
            disabled={busy}
            onClick={() =>
              onUpdateSettings(
                {
                  enabled: true,
                  litterBox: { ...settings.litterBox, powered: false },
                  waterFountain: { ...settings.waterFountain, powered: false },
                  autoFeeder: { ...settings.autoFeeder, powered: false },
                  petDryerOrPurifier: false,
                },
                { relayout: true },
              )
            }
          >
            {L.presetUnpowered[lang]}
          </button>
        </div>
      </div>

      {/* 2. Pet Profile & Powered / Unpowered Dual-Mode Switches */}
      <section className="soft-card pet-section" data-testid="pet-config-section">
        <header className="pet-sec-head">
          <h4>{L.profileTitle[lang]}</h4>
        </header>

        {/* Pet Type + Count */}
        <div className="pet-profile-row">
          <div className="pet-seg-group" role="group" aria-label={L.petType[lang]}>
            {(["cat", "dog", "both"] as PetType[]).map((pt) => (
              <button
                key={pt}
                type="button"
                className={`pet-seg-btn${settings.petType === pt ? " active" : ""}`}
                data-testid={`pet-type-${pt}`}
                onClick={() =>
                  onUpdateSettings(
                    {
                      enabled: true,
                      petType: pt,
                      litterBox: { ...settings.litterBox, enabled: pt !== "dog" },
                      catTreeOrWallRun: pt !== "dog",
                      pawWashStation: pt !== "cat",
                    },
                    { relayout: true },
                  )
                }
              >
                {L[pt][lang]}
              </button>
            ))}
          </div>

          <div className="pet-stepper" aria-label={L.petCount[lang]}>
            <button
              type="button"
              data-testid="pet-count-dec"
              disabled={settings.petCount <= 1}
              onClick={() => onUpdateSettings({ enabled: true, petCount: Math.max(1, settings.petCount - 1) })}
            >
              −
            </button>
            <span data-testid="pet-count-val">{settings.petCount}</span>
            <button
              type="button"
              data-testid="pet-count-inc"
              disabled={settings.petCount >= 5}
              onClick={() => onUpdateSettings({ enabled: true, petCount: Math.min(5, settings.petCount + 1) })}
            >
              +
            </button>
          </div>
        </div>

        {/* Kid + Pet Coexistence Toggle */}
        <label className="pet-toggle-row highlight" data-testid="pet-has-kids-row">
          <div>
            <b>{L.hasKids[lang]}</b>
            <small>{L.hasKidsSub[lang]}</small>
          </div>
          <input
            type="checkbox"
            checked={settings.hasKids}
            data-testid="pet-has-kids-toggle"
            onChange={(e) => onUpdateSettings({ enabled: true, hasKids: e.target.checked })}
          />
        </label>

        {/* Core Dual-Mode Facilities */}
        <div className="pet-device-list">
          {/* Litter Box */}
          <div className="pet-device-card" data-testid="pet-device-litter">
            <div className="pet-device-top">
              <label className="pet-check-inline">
                <input
                  type="checkbox"
                  checked={settings.litterBox.enabled}
                  data-testid="pet-litter-enable"
                  onChange={(e) =>
                    onUpdateSettings(
                      { enabled: true, litterBox: { ...settings.litterBox, enabled: e.target.checked } },
                      { relayout: true },
                    )
                  }
                />
                <b>{L.litterTitle[lang]}</b>
              </label>
              {settings.litterBox.enabled && (
                <div className="pet-power-pill">
                  <button
                    type="button"
                    className={settings.litterBox.powered ? "on bolt" : ""}
                    data-testid="pet-litter-powered-btn"
                    onClick={() =>
                      onUpdateSettings(
                        { enabled: true, litterBox: { ...settings.litterBox, powered: true } },
                        { relayout: true },
                      )
                    }
                  >
                    {L.powered[lang]}
                  </button>
                  <button
                    type="button"
                    className={!settings.litterBox.powered ? "on" : ""}
                    data-testid="pet-litter-unpowered-btn"
                    onClick={() =>
                      onUpdateSettings(
                        { enabled: true, litterBox: { ...settings.litterBox, powered: false } },
                        { relayout: true },
                      )
                    }
                  >
                    {L.unpowered[lang]}
                  </button>
                </div>
              )}
            </div>
            {settings.litterBox.enabled && (
              <div className="pet-loc-chips">
                {(["balcony", "bathroom", "cabinet_embedded", "living", "hallway"] as LitterBoxLocation[]).map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    className={`pet-loc-chip${settings.litterBox.location === loc ? " active" : ""}`}
                    data-testid={`pet-litter-loc-${loc}`}
                    onClick={() =>
                      onUpdateSettings(
                        { enabled: true, litterBox: { ...settings.litterBox, location: loc } },
                        { relayout: true },
                      )
                    }
                  >
                    {LOC_LABELS[loc][lang]}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Water Fountain */}
          <div className="pet-device-card" data-testid="pet-device-water">
            <div className="pet-device-top">
              <label className="pet-check-inline">
                <input
                  type="checkbox"
                  checked={settings.waterFountain.enabled}
                  data-testid="pet-water-enable"
                  onChange={(e) =>
                    onUpdateSettings(
                      { enabled: true, waterFountain: { ...settings.waterFountain, enabled: e.target.checked } },
                      { relayout: true },
                    )
                  }
                />
                <b>{L.waterTitle[lang]}</b>
              </label>
              {settings.waterFountain.enabled && (
                <div className="pet-power-pill">
                  <button
                    type="button"
                    className={settings.waterFountain.powered ? "on bolt" : ""}
                    data-testid="pet-water-powered-btn"
                    onClick={() =>
                      onUpdateSettings(
                        { enabled: true, waterFountain: { ...settings.waterFountain, powered: true } },
                        { relayout: true },
                      )
                    }
                  >
                    {L.powered[lang]}
                  </button>
                  <button
                    type="button"
                    className={!settings.waterFountain.powered ? "on" : ""}
                    data-testid="pet-water-unpowered-btn"
                    onClick={() =>
                      onUpdateSettings(
                        { enabled: true, waterFountain: { ...settings.waterFountain, powered: false } },
                        { relayout: true },
                      )
                    }
                  >
                    {L.unpowered[lang]}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Auto Feeder */}
          <div className="pet-device-card" data-testid="pet-device-feeder">
            <div className="pet-device-top">
              <label className="pet-check-inline">
                <input
                  type="checkbox"
                  checked={settings.autoFeeder.enabled}
                  data-testid="pet-feeder-enable"
                  onChange={(e) =>
                    onUpdateSettings(
                      { enabled: true, autoFeeder: { ...settings.autoFeeder, enabled: e.target.checked } },
                      { relayout: true },
                    )
                  }
                />
                <b>{L.feederTitle[lang]}</b>
              </label>
              {settings.autoFeeder.enabled && (
                <div className="pet-power-pill">
                  <button
                    type="button"
                    className={settings.autoFeeder.powered ? "on bolt" : ""}
                    data-testid="pet-feeder-powered-btn"
                    onClick={() =>
                      onUpdateSettings(
                        { enabled: true, autoFeeder: { ...settings.autoFeeder, powered: true } },
                        { relayout: true },
                      )
                    }
                  >
                    {L.powered[lang]}
                  </button>
                  <button
                    type="button"
                    className={!settings.autoFeeder.powered ? "on" : ""}
                    data-testid="pet-feeder-unpowered-btn"
                    onClick={() =>
                      onUpdateSettings(
                        { enabled: true, autoFeeder: { ...settings.autoFeeder, powered: false } },
                        { relayout: true },
                      )
                    }
                  >
                    {L.unpowered[lang]}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Optional Pet Amenities */}
        <div className="pet-extras">
          <label className="pet-toggle-row">
            <span>{L.catTree[lang]}</span>
            <input
              type="checkbox"
              checked={settings.catTreeOrWallRun}
              data-testid="pet-cat-tree-toggle"
              onChange={(e) => onUpdateSettings({ enabled: true, catTreeOrWallRun: e.target.checked }, { relayout: true })}
            />
          </label>
          <label className="pet-toggle-row">
            <span>{L.dryerPurifier[lang]}</span>
            <input
              type="checkbox"
              checked={settings.petDryerOrPurifier}
              data-testid="pet-dryer-toggle"
              onChange={(e) => onUpdateSettings({ enabled: true, petDryerOrPurifier: e.target.checked })}
            />
          </label>
          <label className="pet-toggle-row">
            <span>{L.pawWash[lang]}</span>
            <input
              type="checkbox"
              checked={settings.pawWashStation}
              data-testid="pet-paw-wash-toggle"
              onChange={(e) => onUpdateSettings({ enabled: true, pawWashStation: e.target.checked }, { relayout: true })}
            />
          </label>
        </div>

        <div className="pet-action-stack">
          <button
            type="button"
            className="btn-pill primary pet-apply-btn"
            data-testid="pet-apply-layout-btn"
            disabled={busy}
            onClick={onApplyLayout}
          >
            <Icon name="paw" size={15} />
            <span>{busy ? "…" : L.applyBtn[lang]}</span>
          </button>
          {previewOnly && onSaveOrAuth && (
            <button
              type="button"
              className="btn-pill pet-save-btn"
              data-testid="pet-save-btn"
              onClick={onSaveOrAuth}
            >
              {L.saveBtn[lang]}
            </button>
          )}
        </div>
        {previewOnly && <p className="muted tiny pet-preview-note">{L.previewHint[lang]}</p>}
      </section>

      {/* 3. Live MEP Electrical Linkage Preview */}
      <section className="soft-card pet-section" data-testid="pet-mep-section">
        <header className="pet-sec-head">
          <h4>{L.mepTitle[lang]}</h4>
          <div className="pet-sec-actions">
            <button
              type="button"
              className={`pet-mini-btn${xrayActive ? " active" : ""}`}
              data-testid="pet-mep-xray-toggle"
              onClick={() => onToggleXray(!xrayActive)}
            >
              <Icon name="bolt" size={12} />
              <span>{L.xrayBtn[lang]}</span>
            </button>
            <button
              type="button"
              className="pet-mini-btn"
              data-testid="pet-mep-handover-btn"
              onClick={onOpenMepHandover}
            >
              <span>{L.handoverBtn[lang]}</span>
            </button>
          </div>
        </header>

        {petSockets.length > 0 ? (
          <div className="pet-socket-list" data-testid="pet-mep-socket-list">
            {petSockets.map((pt) => (
              <button
                key={pt.id}
                type="button"
                className="pet-socket-item"
                data-testid={`pet-socket-${pt.device}`}
                onClick={() => onSelectSocket(pt)}
              >
                <span className="pet-socket-badge">⚡ {Math.round(pt.h * 1000)}mm</span>
                <div className="pet-socket-copy">
                  <b>
                    {DEVICE_LABEL[pt.device][lang]}
                    {pt.roomName ? ` · ${pt.roomName[lang]}` : ""}
                  </b>
                  <small>{pt.reason[lang]}</small>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="pet-zero-mep" data-testid="pet-mep-zero-banner">
            <Icon name="check" size={14} />
            <span>{L.zeroMepBanner[lang]}</span>
          </div>
        )}
      </section>

      {/* 4. 6-Point 3D Fly-To Audit */}
      <section className="soft-card pet-section" data-testid="pet-audit-section">
        <header className="pet-sec-head">
          <div>
            <h4>{L.auditTitle[lang]}</h4>
            <p className="muted tiny">{L.clickFlyHint[lang]}</p>
          </div>
          <button
            type="button"
            className={`pet-mini-btn${showBeacons ? " active" : ""}`}
            data-testid="pet-beacons-toggle"
            onClick={() => onToggleBeacons(!showBeacons)}
          >
            <span>{L.beaconsLabel[lang]}</span>
          </button>
        </header>

        <div className="pet-audit-list">
          {report.checks.map((chk) => {
            const active = activeCheckId === chk.id;
            return (
              <article
                key={chk.id}
                className={`pet-audit-card status-${chk.status}${active ? " active" : ""}`}
                data-testid={`pet-audit-card-${chk.id}`}
                data-status={chk.status}
              >
                <button
                  type="button"
                  className="pet-audit-hit"
                  onClick={() => onSelectCheck(chk)}
                >
                  <div className="pet-audit-top">
                    <span className={`pet-status-chip ${chk.status}`}>{statusTag(chk.status)}</span>
                    <b>{chk.title[lang]}</b>
                    <span className="pet-room-tag">{chk.roomName[lang]}</span>
                  </div>
                  <p className="pet-audit-summary">{chk.summary[lang]}</p>
                  <p className="pet-audit-detail muted tiny">{chk.detail[lang]}</p>
                </button>
                {chk.canAutoFix && chk.actionLabel && (
                  <button
                    type="button"
                    className="btn-pill small pet-fix-btn"
                    data-testid={`pet-audit-fix-${chk.id}`}
                    disabled={busy}
                    onClick={onApplyLayout}
                  >
                    {chk.actionLabel[lang]}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <button
        type="button"
        className="btn-pill pet-ask-ai"
        data-testid="pet-ask-ai-btn"
        onClick={onAskAi}
      >
        <Icon name="chat" size={14} />
        <span>{L.askAi[lang]}</span>
      </button>
    </div>
  );
}

export default PetHomePanel;
