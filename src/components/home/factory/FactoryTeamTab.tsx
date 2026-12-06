"use client";

import { memo, useState, type FormEvent } from "react";
import type {
  FactoryMemberRecord,
  FactoryPermissions,
  FactoryRole,
} from "@/lib/factoryAuth";
import { FACTORY_ROLE_LABELS } from "./factoryShared";

export type FactoryTeamTabProps = {
  memberRole: FactoryRole;
  permissions: FactoryPermissions;
  isDemoProtected: boolean;
  members: FactoryMemberRecord[];
  onMembersChange: (updater: (prev: FactoryMemberRecord[]) => FactoryMemberRecord[]) => void;
  onUnauthorized: () => void;
  onBusyChange?: (busy: boolean) => void;
};

export const FactoryTeamTab = memo(function FactoryTeamTab({
  memberRole,
  permissions,
  isDemoProtected,
  members,
  onMembersChange,
  onUnauthorized,
  onBusyChange,
}: FactoryTeamTabProps) {
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<FactoryRole>("estimator");
  const [newTitle, setNewTitle] = useState("");
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamFeedback, setTeamFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [createdCreds, setCreatedCreds] = useState<{ username: string; password: string } | null>(null);

  const setBusyBoth = (b: boolean) => {
    setTeamBusy(b);
    onBusyChange?.(b);
  };

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    setBusyBoth(true);
    setTeamFeedback(null);
    setCreatedCreds(null);
    try {
      const res = await fetch("/api/factory/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          displayName: newDisplayName || undefined,
          password: newPassword || undefined,
          role: newRole,
          title: newTitle || undefined,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      onMembersChange((prev) => [...prev, j.member as FactoryMemberRecord]);
      setCreatedCreds(j.initialCredentials as { username: string; password: string });
      setTeamFeedback({ type: "ok", text: `已成功新增成员「${j.member.displayName}」。` });
      setNewUsername("");
      setNewDisplayName("");
      setNewPassword("");
      setNewTitle("");
    } catch (err) {
      setTeamFeedback({ type: "error", text: (err as Error).message });
    } finally {
      setBusyBoth(false);
    }
  }

  async function handlePatchMember(memberId: string, patch: { role?: FactoryRole; status?: "active" | "disabled" }) {
    setBusyBoth(true);
    setTeamFeedback(null);
    try {
      const res = await fetch(`/api/factory/members/${encodeURIComponent(memberId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      onMembersChange((prev) => prev.map((m) => (m.id === memberId ? (j.member as FactoryMemberRecord) : m)));
      setTeamFeedback({ type: "ok", text: "成员权限与状态已更新。" });
    } catch (err) {
      setTeamFeedback({ type: "error", text: (err as Error).message });
    } finally {
      setBusyBoth(false);
    }
  }

  async function handleDeleteMember(memberId: string) {
    setBusyBoth(true);
    setTeamFeedback(null);
    try {
      const res = await fetch(`/api/factory/members/${encodeURIComponent(memberId)}`, { method: "DELETE" });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      onMembersChange((prev) => prev.filter((m) => m.id !== memberId));
      setTeamFeedback({ type: "ok", text: "已移除该成员。" });
    } catch (err) {
      setTeamFeedback({ type: "error", text: (err as Error).message });
    } finally {
      setBusyBoth(false);
    }
  }

  return (
    <div className="fp2-stack" data-testid="fp-panel-team">
      <section className="fp2-panel">
        <h3>三角色权限矩阵（RBAC）</h3>
        <p className="muted small">
          工厂账号实施严格的最小权限控制与跨厂租户隔离，防止车间误改报价或跨厂越权访问。
        </p>
        <div className="fp-table-scroll">
          <table className="ex-table fp-matrix-table">
            <thead>
              <tr>
                <th>角色</th>
                <th>查看询价与规格</th>
                <th>报价 / 阶梯价 / 一键转排产</th>
                <th>推进排产 / CNC 开料单</th>
                <th>AI 副驾与成员管理</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><span className="fp-role-pill fp-role-owner">厂长 / 管理员 (owner)</span></td>
                <td>✓ 允许</td>
                <td>✓ 允许</td>
                <td>✓ 允许</td>
                <td>✓ 全权限（含最后一位厂长保护）</td>
              </tr>
              <tr>
                <td><span className="fp-role-pill fp-role-estimator">报价 / 接单员 (estimator)</span></td>
                <td>✓ 允许</td>
                <td>✓ 允许</td>
                <td>仅检视与下载 / ✗ 不可改排产</td>
                <td>AI 报价可回填 / ✗ 成员 403</td>
              </tr>
              <tr>
                <td><span className="fp-role-pill fp-role-production">生产 / 拆单员 (production)</span></td>
                <td>✓ 允许</td>
                <td>✗ 403 拒绝</td>
                <td>✓ 完整 MES 与唛头打印</td>
                <td>AI 审单/套料可用 / ✗ 报价与成员 403</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {!permissions.canManageMembers ? (
        <section className="fp2-panel fp-rbac-notice" data-testid="rbac-team-readonly">
          <h3>当前角色为「{FACTORY_ROLE_LABELS[memberRole]}」</h3>
          <p className="small">
            成员账号创建、角色分配、停用与移除仅限「厂长 / 管理员（owner）」操作。如需调整权限，请联系本厂厂长。
          </p>
        </section>
      ) : (
        <>
          <section className="fp2-panel">
            <div className="fp2-panel-head">
              <h3>本厂成员列表（{members.length} 人）</h3>
              <div className="row-gap">
                {isDemoProtected && <span className="chip warn">演示工厂只读保护</span>}
                <span className="fp2-muted-xs">系统自动防止停用或移除最后一位在职厂长</span>
              </div>
            </div>

            {isDemoProtected && (
              <div className="fp-rbac-notice" role="status" data-testid="demo-team-readonly">
                <b>演示工厂只读保护：</b>演示工厂的成员列表、角色与启停状态已锁定只读，防止公共演示环境被误删或停用（如需体验完整成员管理权限，请退出后注册独立新厂账号）。
              </div>
            )}

            {teamFeedback && (
              <p className={`login-alert ${teamFeedback.type === "error" ? "error" : "info"}`} role="status">
                {teamFeedback.text}
              </p>
            )}

            {createdCreds && (
              <div className="fp-creds-banner" role="status" data-testid="created-member-creds">
                <b>新成员初始登录凭证（请安全交付给同事）：</b>
                <span>账号：<code>{createdCreds.username}</code></span>
                <span>初始密码：<code>{createdCreds.password}</code></span>
              </div>
            )}

            <div className="fp-table-scroll">
              <table className="ex-table">
                <thead>
                  <tr>
                    <th>姓名 / 登录账号</th>
                    <th>岗位</th>
                    <th>角色权限</th>
                    <th>状态</th>
                    <th className="num">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id} data-testid={`member-row-${m.username}`}>
                      <td>
                        <b>{m.displayName}</b>
                        <div className="muted tiny"><code>{m.username}</code></div>
                      </td>
                      <td>{m.title}</td>
                      <td>
                        <select
                          value={m.role}
                          disabled={teamBusy || isDemoProtected}
                          aria-label={`${m.displayName} 角色`}
                          onChange={(e) => void handlePatchMember(m.id, { role: e.target.value as FactoryRole })}
                        >
                          <option value="owner">厂长 / 管理员 (owner)</option>
                          <option value="estimator">报价 / 接单员 (estimator)</option>
                          <option value="production">生产 / 拆单员 (production)</option>
                        </select>
                      </td>
                      <td>
                        <span className={`chip ${m.status === "active" ? "ok" : "risk"}`}>
                          {m.status === "active" ? "在职" : "已停用"}
                        </span>
                      </td>
                      <td className="num">
                        <div className="row-gap" style={{ justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="btn-pill ghost small"
                            disabled={teamBusy || isDemoProtected}
                            onClick={() =>
                              void handlePatchMember(m.id, {
                                status: m.status === "active" ? "disabled" : "active",
                              })
                            }
                          >
                            {m.status === "active" ? "停用" : "启用"}
                          </button>
                          <button
                            type="button"
                            className="btn-pill ghost small"
                            disabled={teamBusy || isDemoProtected}
                            onClick={() => void handleDeleteMember(m.id)}
                          >
                            移除
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="fp2-panel">
            <div className="fp2-panel-head">
              <h3>新增本厂成员账号</h3>
              {isDemoProtected && <span className="chip warn">演示工厂只读保护</span>}
            </div>
            <form className="fp-member-form" onSubmit={(e) => void handleAddMember(e)}>
              <div className="fp-grid-3">
                <label className="field">
                  <span>登录账号（必填）</span>
                  <input
                    required
                    disabled={isDemoProtected}
                    minLength={3}
                    maxLength={32}
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="如：foshan_qc_01"
                    name="memberUsername"
                  />
                </label>
                <label className="field">
                  <span>姓名 / 称呼</span>
                  <input
                    disabled={isDemoProtected}
                    maxLength={40}
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder="如：质检员·李工"
                    name="memberDisplayName"
                  />
                </label>
                <label className="field">
                  <span>角色权限</span>
                  <select disabled={isDemoProtected} value={newRole} onChange={(e) => setNewRole(e.target.value as FactoryRole)} name="memberRole">
                    <option value="estimator">报价 / 接单员 (estimator)</option>
                    <option value="production">生产 / 拆单员 (production)</option>
                    <option value="owner">厂长 / 管理员 (owner)</option>
                  </select>
                </label>
                <label className="field">
                  <span>初始密码（留空则自动生成）</span>
                  <input
                    disabled={isDemoProtected}
                    type="text"
                    maxLength={128}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="至少 6 位，留空自动生成"
                    name="memberPassword"
                  />
                </label>
                <label className="field">
                  <span>岗位职称（可选）</span>
                  <input
                    disabled={isDemoProtected}
                    maxLength={40}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="如：海外报价专员"
                    name="memberTitle"
                  />
                </label>
              </div>
              <div>
                <button type="submit" className="fp2-btn primary" disabled={teamBusy || isDemoProtected}>
                  {teamBusy ? "创建中…" : "+ 创建成员账号"}
                </button>
              </div>
            </form>
          </section>
        </>
      )}
    </div>
  );
});
