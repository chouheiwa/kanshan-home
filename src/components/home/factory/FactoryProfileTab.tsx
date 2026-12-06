"use client";

import { memo, useState, type FormEvent } from "react";
import type { FactoryPermissions, FactoryRecord, FactoryRole } from "@/lib/factoryAuth";
import { CATALOG_KEY_OPTIONS, FACTORY_ECO_CERT_OPTIONS } from "@/lib/home/factoryCatalog";
import type { AuthenticatedFactoryDeskPayload } from "@/lib/home/factoryDesk";
import { FACTORY_REVIEW_TAG_LABELS, type B2bLang } from "@/lib/home/factoryI18n";
import { FACTORY_ROLE_LABELS, PORT_OPTIONS } from "./factoryShared";

export type FactoryProfileTabProps = {
  b2bLang: B2bLang;
  factory: FactoryRecord;
  memberRole: FactoryRole;
  permissions: FactoryPermissions;
  isDemoProtected: boolean;
  reviews: AuthenticatedFactoryDeskPayload["reviews"];
  privacyShield: AuthenticatedFactoryDeskPayload["privacyShield"];
  onFactoryUpdated: (nextFactory: FactoryRecord) => void;
  onUnauthorized: () => void;
  onBusyChange?: (busy: boolean) => void;
};

export const FactoryProfileTab = memo(function FactoryProfileTab({
  b2bLang,
  factory,
  memberRole,
  permissions,
  isDemoProtected,
  reviews,
  privacyShield,
  onFactoryUpdated,
  onUnauthorized,
  onBusyChange,
}: FactoryProfileTabProps) {
  const canEditProfileEffective = permissions.canEditProfile && !isDemoProtected;

  const [profName, setProfName] = useState(factory.name);
  const [profCity, setProfCity] = useState(factory.city);
  const [profLeadDays, setProfLeadDays] = useState(String(factory.leadDays));
  const [profMoq, setProfMoq] = useState(String(factory.moqCny));
  const [profSpecialties, setProfSpecialties] = useState(factory.specialties.join("，"));
  const [profCerts, setProfCerts] = useState<string[]>(factory.certifications ?? ["ENF", "PUR/激光封边"]);
  const [profPorts, setProfPorts] = useState<string[]>(factory.supportedPorts ?? ["SG"]);
  const [profCatalogKeys, setProfCatalogKeys] = useState<string[]>(
    factory.catalogKeys?.length
      ? factory.catalogKeys
      : factory.catalogKey
        ? [factory.catalogKey]
        : [],
  );
  const [profBusy, setProfBusy] = useState(false);
  const [profFeedback, setProfFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setProfBusy(true);
    onBusyChange?.(true);
    setProfFeedback(null);
    try {
      const specialties = profSpecialties
        .split(/[,，、;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/factory/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: profName,
          city: profCity,
          leadDays: Number(profLeadDays),
          moqCny: Number(profMoq),
          specialties,
          certifications: profCerts,
          supportedPorts: profPorts,
          catalogKeys: profCatalogKeys,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      onFactoryUpdated(j.factory as FactoryRecord);
      setProfFeedback({ type: "ok", text: "工厂档案与产能配置已保存。" });
    } catch (err) {
      setProfFeedback({ type: "error", text: (err as Error).message });
    } finally {
      setProfBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
    <div className="fp2-stack" data-testid="fp-panel-profile">
      <section className="fp2-panel">
        <div className="fp2-panel-head">
          <h3>工厂档案与产能配置</h3>
          {isDemoProtected ? (
            <span className="chip warn">演示工厂只读保护</span>
          ) : (
            !permissions.canEditProfile && <span className="chip plain">仅厂长 / 管理员可编辑</span>
          )}
        </div>

        {isDemoProtected ? (
          <div className="fp-rbac-notice" role="status" data-testid="demo-profile-readonly">
            <b>演示工厂只读保护：</b>演示工厂基础资料与口岸配置不可修改（如需体验完整管理权限请退出后新建独立工厂账号）。
          </div>
        ) : (
          !permissions.canEditProfile && (
            <div className="fp-rbac-notice" role="status" data-testid="rbac-profile-readonly">
              <b>只读档案：</b>当前角色「{FACTORY_ROLE_LABELS[memberRole]}」仅可查阅本厂档案参数；修改工厂产能与出口口岸配置需由「厂长 / 管理员（owner）」操作。
            </div>
          )
        )}

        <form className="fp-profile-form" onSubmit={(e) => void handleSaveProfile(e)}>
          <div className="fp-grid-2">
            <label className="field">
              <span>工厂全称</span>
              <input required disabled={!canEditProfileEffective} value={profName} onChange={(e) => setProfName(e.target.value)} />
            </label>
            <label className="field">
              <span>产业带所在城市</span>
              <input disabled={!canEditProfileEffective} value={profCity} onChange={(e) => setProfCity(e.target.value)} />
            </label>
            <label className="field">
              <span>标准排产交期（天）</span>
              <input type="number" min={3} max={120} disabled={!canEditProfileEffective} value={profLeadDays} onChange={(e) => setProfLeadDays(e.target.value)} />
            </label>
            <label className="field">
              <span>出口定制起订金额 MOQ（元）</span>
              <input type="number" min={500} step="500" disabled={!canEditProfileEffective} value={profMoq} onChange={(e) => setProfMoq(e.target.value)} />
            </label>
          </div>

          <label className="field">
            <span>核心工艺与板材专长（以中文逗号分隔）</span>
            <input disabled={!canEditProfileEffective} value={profSpecialties} onChange={(e) => setProfSpecialties(e.target.value)} />
          </label>

          <div className="field">
            <span>支持目的国 / 配送区域</span>
            <div className="fp-port-grid">
              {PORT_OPTIONS.map((p) => {
                const checked = profPorts.includes(p.code);
                return (
                  <label key={p.code} className={`fp-port-chip ${checked ? "on" : ""}`}>
                    <input
                      type="checkbox"
                      disabled={!canEditProfileEffective}
                      checked={checked}
                      onChange={(e) =>
                        setProfPorts((cur) =>
                          e.target.checked ? [...cur, p.code] : cur.filter((x) => x !== p.code),
                        )
                      }
                    />
                    <span>{p.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="field" data-testid="profile-eco-certs">
            <span>环保与安全工艺资质认证（可多选，用于对齐母婴/宠物/出口标准）</span>
            <div className="fp-port-grid">
              {FACTORY_ECO_CERT_OPTIONS.map((cert) => {
                const checked = profCerts.includes(cert);
                return (
                  <label key={cert} className={`fp-port-chip ${checked ? "on" : ""}`}>
                    <input
                      type="checkbox"
                      disabled={!canEditProfileEffective}
                      checked={checked}
                      onChange={(e) =>
                        setProfCerts((cur) =>
                          e.target.checked ? [...cur, cert] : cur.filter((x) => x !== cert),
                        )
                      }
                    />
                    <span>{cert}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="field" data-testid="profile-catalog-keys">
            <span>承接询价目录类目（多 catalog_keys 路由映射）</span>
            <div className="fp-port-grid">
              {CATALOG_KEY_OPTIONS.map((opt) => {
                const checked = profCatalogKeys.includes(opt.key);
                return (
                  <label key={opt.key} className={`fp-port-chip ${checked ? "on" : ""}`}>
                    <input
                      type="checkbox"
                      disabled={!canEditProfileEffective}
                      checked={checked}
                      onChange={(e) =>
                        setProfCatalogKeys((cur) =>
                          e.target.checked ? [...cur, opt.key] : cur.filter((x) => x !== opt.key),
                        )
                      }
                    />
                    <span>{opt.category} · {opt.key}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {profFeedback && (
            <p className={`login-alert ${profFeedback.type === "error" ? "error" : "info"}`} role="status">
              {profFeedback.text}
            </p>
          )}

          {canEditProfileEffective && (
            <div>
              <button type="submit" className="fp2-btn primary" disabled={profBusy}>
                {profBusy ? "保存中…" : "保存工厂档案"}
              </button>
            </div>
          )}
        </form>
      </section>

      <div className="fp-grid-2">
        <section className="fp2-panel">
          <h3>匿名业主口碑汇总</h3>
          {reviews && reviews.count > 0 ? (
            <>
              <p className="small">
                综合评分 <b>★ {reviews.avg}</b>（基于 {reviews.count} 条已采用报价业主匿名评价）
              </p>
              <div className="chip-row">
                {reviews.tags.map((t) => (
                  <span key={t.tag} className="chip ok">
                    {FACTORY_REVIEW_TAG_LABELS[t.tag][b2bLang]} × {t.n}
                  </span>
                ))}
              </div>
              {reviews.comments.length > 0 && (
                <ul className="fd-comments">
                  {reviews.comments.map((c, i) => (
                    <li key={i}>★{c.rating} · {c.text}</li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="muted small">暂无匿名业主评价。完成海外订单交付后，业主可在验收页提交脱敏评价。</p>
          )}
        </section>

        <section className="fp2-panel fp-privacy-card">
          <h3>跨境最小信息隔离保障</h3>
          <p className="muted small">
            看山家装严格执行 B2B 跨境合规与业主隐私脱敏协议，工厂工作台、AI 副驾与导出文件仅包含生产履约必需参数：
          </p>
          <div className="fp-privacy-cols">
            <div>
              <small className="fp-priv-label ok">本工作台可见</small>
              <ul>
                {privacyShield.visibleScope.map((x) => <li key={x}>{x}</li>)}
              </ul>
            </div>
            <div>
              <small className="fp-priv-label risk">平台强制屏蔽</small>
              <ul>
                {privacyShield.hiddenFields.map((x) => <li key={x}>{x}</li>)}
              </ul>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
});
