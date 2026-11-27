"use client";

// 看山工厂 AI 副驾（FactoryAiCopilot）：
// 4 大佛山出海工厂 1 键场景胶囊 + 上下文感知（当前选中的订单/询价/拼单）+ 可信 AI 审计条 + RBAC 门控一键回填报价与中英双语复制。
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  AuditOverseasOrderResult,
  CalculateTieredQuoteResult,
  DraftBilingualReplyResult,
  FactoryAiCopilotResponse,
  FactoryAiToolName,
  OptimizeBatchNestingResult,
} from "@/lib/factoryAi";
import type { FactoryPermissions, FactoryRole } from "@/lib/factoryAuth";

export type FactoryAiContextTarget = {
  kind: "order" | "rfq" | "group" | "overview";
  id?: string;
  label: string;
  dest?: string;
};

type ChatEntry = {
  id: string;
  role: "user" | "assistant";
  text: string;
  response?: FactoryAiCopilotResponse;
  error?: string;
};

const SCENARIO_CAPSULES: {
  tool: FactoryAiToolName;
  icon: string;
  label: string;
  prompt: string;
}[] = [
  {
    tool: "audit_overseas_order",
    icon: "🔍",
    label: "审当前海外单的工艺与出口合规坑",
    prompt: "帮我审一下当前选中海外订单/询价单的防潮封边、电梯入户、防倾倒合规与返工风险，翻成佛山车间能直接照做的工艺清单。",
  },
  {
    tool: "calculate_tiered_quote",
    icon: "💰",
    label: "按 25% 毛利试算三档拼单阶梯价",
    prompt: "按 25% 目标毛利率帮我核算当前询价/拼单的板材、五金、PUR 封边与木架成本，给出 1 户 / 3 户 / 5 户三档建议出厂价。",
  },
  {
    tool: "optimize_batch_nesting",
    icon: "📐",
    label: "多单同色合单套料省板材 & 装柜建议",
    prompt: "扫描本厂全部在产与待报价订单，算一下同色板材合单套料能省几张 1220×2440 大板，以及建议发 LCL 还是 20GP / 40HQ 装柜。",
  },
  {
    tool: "draft_bilingual_reply",
    icon: "🌐",
    label: "把中文工期/工艺说明译成专业英文回复",
    prompt: "告诉新加坡客户：为了适配高湿气候，本批次升级 1.5mm PUR 防水封边防潮需要多 3 天工期，原确认报价不变，请帮我写成专业礼貌的中英双语回复。",
  },
];

const SCENARIO_CAPSULES_CN: {
  tool: FactoryAiToolName;
  icon: string;
  label: string;
  prompt: string;
}[] = [
  {
    tool: "audit_overseas_order",
    icon: "🔍",
    label: "审当前国内单的工艺与直发避坑",
    prompt: "帮我审一下当前选中中国大陆国内直发订单/询价单的 ENF 环保等级、南北气候含水率/PUR 防潮封边、电梯入户尺寸与返工风险，翻成佛山车间能直接照做的工艺清单。",
  },
  {
    tool: "calculate_tiered_quote",
    icon: "💰",
    label: "按 25% 毛利试算三档团购阶梯价",
    prompt: "按 25% 目标毛利率帮我核算当前国内询价/小区团购的 ENF 板材、五金、PUR 封边与国内防撞打包成本，给出 1 户 / 3 户 / 5 户三档建议出厂价。",
  },
  {
    tool: "optimize_batch_nesting",
    icon: "📐",
    label: "多单同色合单套料省板材 & 专车配载",
    prompt: "扫描本厂全部在产与待报价订单，算一下同色板材合单套料能省几张 1220×2440 大板，以及国内专线零担与 4.2m / 6.8m 专车配载建议。",
  },
  {
    tool: "draft_bilingual_reply",
    icon: "💬",
    label: "生成中文国内业主交期与复尺回复",
    prompt: "告诉国内深圳业主：为了适配南方梅雨回南天，本批次升级 1.0mm PUR 防潮封边需要多 3 天工期，原确认人民币报价不变，请帮我写成专业礼貌的中文微信沟通回复。",
  },
];

const yuan = (n: number) => `¥${Math.round(n).toLocaleString("en")}`;

/** 将 AI 回复中的 **加粗** 片段渲染为原生 <strong>，避免出现裸星号 */
function RichAiText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <div className="fp2-ai-reply-text">
      {parts.map((part, i) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </div>
  );
}

function StructuredToolCard({
  res,
  permissions,
  onApplyQuote,
}: {
  res: FactoryAiCopilotResponse;
  permissions: FactoryPermissions;
  onApplyQuote?: (payload: CalculateTieredQuoteResult) => void;
}) {
  const [copiedEn, setCopiedEn] = useState(false);
  const tr = res.toolResult;

  if (tr.tool === "audit_overseas_order") {
    const a: AuditOverseasOrderResult = tr;
    return (
      <div className="fp2-ai-struct" data-testid="ai-result-audit">
        <div className="fp2-ai-struct-head">
          <b>海外审单风险清单 · {a.destinationName}</b>
          <span className={`fp2-risk-pill ${a.riskScore >= 70 ? "high" : "mid"}`}>
            防返工关注度 {a.riskScore}/100
          </span>
        </div>
        <ul className="fp2-ai-risk-list">
          {a.risks.map((r, i) => (
            <li key={i} className={`fp2-ai-risk ${r.severity}`}>
              <div className="fp2-ai-risk-top">
                <span className="fp2-ai-sev">
                  {r.severity === "critical" ? "必改" : r.severity === "warning" ? "提醒" : "复核"}
                </span>
                <b>{r.title}</b>
              </div>
              <p>{r.workshopAction}</p>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (tr.tool === "calculate_tiered_quote") {
    const q: CalculateTieredQuoteResult = tr;
    return (
      <div className="fp2-ai-struct" data-testid="ai-result-quote">
        <div className="fp2-ai-struct-head">
          <b>三档拼单阶梯报价试算（目标毛利 {q.targetMarginPct}%）</b>
          <span className="fp2-mono fp2-muted-xs">预估 {q.estimatedSheets} 张大板</span>
        </div>
        <div className="fp2-ai-cost-strip">
          <span>板材 {yuan(q.costBreakdown.boardCostCny)}</span>
          <span>五金 {yuan(q.costBreakdown.hardwareCostCny)}</span>
          <span>PUR封边 {yuan(q.costBreakdown.edgeBandingCny)}</span>
          <span>CNC人工 {yuan(q.costBreakdown.cncLaborCny)}</span>
          <span>出口木架 {yuan(q.costBreakdown.exportCrateCny)}</span>
          <b>总成本 {yuan(q.costBreakdown.totalDirectCostCny)}</b>
        </div>
        <div className="fp2-ai-tier-cards">
          {q.tiers.map((t) => (
            <div key={t.minHouseholds} className="fp2-ai-tier">
              <div className="fp2-ai-tier-top">
                <b>{t.tierLabel}</b>
                <span className="fp2-chip-green">毛利 {t.estimatedMarginPct}%</span>
              </div>
              <div className="fp2-ai-tier-price fp2-mono">
                {yuan(t.unitBatchCny)} <small>/ 户</small>
              </div>
              <div className="fp2-muted-xs">
                {t.minHouseholds} 户总价 {yuan(t.totalBatchCny)} · 户均毛利 {yuan(t.estimatedGrossProfitPerHomeCny)}
              </div>
            </div>
          ))}
        </div>
        <div className="fp2-ai-apply-row">
          {permissions.canQuote && onApplyQuote ? (
            <button
              type="button"
              className="fp2-btn primary"
              data-testid="ai-apply-tiered-quote"
              onClick={() => onApplyQuote(q)}
            >
              ⚡ 一键填入阶梯报价单
            </button>
          ) : (
            <span className="fp2-rbac-pill" data-testid="ai-quote-rbac-lock">
              🔒 当前角色仅可查阅核算结果，填入报价单限厂长 / 报价员
            </span>
          )}
        </div>
      </div>
    );
  }

  if (tr.tool === "optimize_batch_nesting") {
    const n: OptimizeBatchNestingResult = tr;
    return (
      <div className="fp2-ai-struct" data-testid="ai-result-nesting">
        <div className="fp2-ai-struct-head">
          <b>多单同色合单套料 &amp; 装柜方案</b>
          <span className="fp2-chip-green">
            省 {n.totalSavedBoards} 张大板（{yuan(n.estimatedMaterialSavingCny)}）
          </span>
        </div>
        <div className="fp2-ai-kpi-mini">
          <div>
            <small>单排 → 合单</small>
            <b className="fp2-mono">{n.totalSeparateBoards} → {n.totalCombinedBoards} 张</b>
          </div>
          <div>
            <small>板材利用率提升</small>
            <b className="fp2-mono">{n.avgBeforeUtilPct}% → {n.avgAfterUtilPct}%</b>
          </div>
          <div>
            <small>推荐柜型</small>
            <b>{n.containerPlan.recommendedContainer}</b>
          </div>
        </div>
        <ul className="fp2-ai-seq">
          {n.containerPlan.loadingSequence.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      </div>
    );
  }

  const b: DraftBilingualReplyResult = tr;
  return (
    <div className="fp2-ai-struct" data-testid="ai-result-bilingual">
      <div className="fp2-ai-struct-head">
        <b>中英双语海外客商回复</b>
        <button
          type="button"
          className="fp2-btn secondary sm"
          onClick={async () => {
            await navigator.clipboard
              .writeText(`${b.chineseReply}\n\n---\n\n${b.englishReply}`)
              .catch(() => {});
            setCopiedEn(true);
            setTimeout(() => setCopiedEn(false), 1800);
          }}
        >
          {copiedEn ? "已复制双语消息 ✓" : "📋 复制双语回复"}
        </button>
      </div>
      <div className="fp2-bilingual-box">
        <small>中文确认版</small>
        <p>{b.chineseReply}</p>
      </div>
      <div className="fp2-bilingual-box en">
        <small>English Customer Reply</small>
        <p>{b.englishReply}</p>
      </div>
      <div className="fp2-safety-row">
        {b.safetyChecks.map((s) => (
          <span key={s}>{s}</span>
        ))}
      </div>
    </div>
  );
}

export function FactoryAiCopilot({
  open,
  onClose,
  contextTarget,
  permissions,
  roleLabel,
  pendingTrigger,
  onPendingHandled,
  onApplyTieredQuote,
}: {
  open: boolean;
  onClose: () => void;
  contextTarget: FactoryAiContextTarget;
  permissions: FactoryPermissions;
  role: FactoryRole;
  roleLabel: string;
  pendingTrigger: { tool: FactoryAiToolName; prompt?: string } | null;
  onPendingHandled: () => void;
  onApplyTieredQuote: (result: CalculateTieredQuoteResult) => void;
}) {
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [stepText, setStepText] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  async function sendPrompt(prompt: string, explicitTool?: FactoryAiToolName) {
    const clean = prompt.trim();
    if (!clean && !explicitTool) return;
    const userId = `u_${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: userId, role: "user", text: clean || explicitTool || "执行工厂 AI 分析" },
    ]);
    setBusy(true);
    setStepText("步骤 1/2：确定性工厂引擎核定板材、成本与出口规范…");

    const stepTimer = setTimeout(() => {
      setStepText("步骤 2/2：AI 副驾综合生成车间指导建议…");
    }, 650);

    try {
      const payload: Record<string, unknown> = {
        message: clean,
        ...(explicitTool ? { tool: explicitTool } : {}),
        ...(contextTarget.kind === "order" && contextTarget.id ? { orderId: contextTarget.id } : {}),
        ...(contextTarget.kind === "rfq" && contextTarget.id ? { rfqNo: contextTarget.id } : {}),
        ...(contextTarget.kind === "group" && contextTarget.id ? { groupId: contextTarget.id } : {}),
        ...(explicitTool === "draft_bilingual_reply" ? { bossNote: clean } : {}),
      };
      const res = await fetch("/api/factory/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      }
      const data = j as FactoryAiCopilotResponse;
      setMessages((prev) => [
        ...prev,
        { id: `a_${Date.now()}`, role: "assistant", text: data.reply, response: data },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          text: "",
          error: (err as Error).message,
        },
      ]);
    } finally {
      clearTimeout(stepTimer);
      setBusy(false);
      setStepText("");
    }
  }

  useEffect(() => {
    if (open && pendingTrigger) {
      const preset = SCENARIO_CAPSULES.find((c) => c.tool === pendingTrigger.tool);
      void sendPrompt(pendingTrigger.prompt || preset?.prompt || "", pendingTrigger.tool);
      onPendingHandled();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingTrigger]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, busy]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim() || busy) return;
    const text = input;
    setInput("");
    void sendPrompt(text);
  }

  if (!open) return null;

  return (
    <aside
      className="fp2-ai-drawer"
      aria-label="看山工厂 AI 副驾"
      data-testid="factory-ai-copilot"
    >
      <header className="fp2-ai-head">
        <div className="fp2-ai-title">
          <span className="fp2-ai-spark">✨</span>
          <div>
            <h3>看山工厂 AI 副驾</h3>
            <small>确定性算料核价 · 零业主 PII · {roleLabel}</small>
          </div>
        </div>
        <button
          type="button"
          className="fp2-icon-btn"
          aria-label="关闭 AI 副驾"
          data-testid="factory-ai-close"
          onClick={onClose}
        >
          ✕
        </button>
      </header>

      {/* 当前审单上下文指示条 */}
      <div className="fp2-ai-ctx" data-testid="factory-ai-context">
        <span>当前上下文：</span>
        <b>{contextTarget.label}</b>
        {contextTarget.dest && <em className="fp2-ctx-dest">{contextTarget.dest}</em>}
      </div>

      {/* 4 个一键佛山工厂场景胶囊 */}
      <div className="fp2-ai-capsules" aria-label="工厂 AI 快捷场景">
        {(String(contextTarget.dest ?? "").trim().toUpperCase() === "CN" ? SCENARIO_CAPSULES_CN : SCENARIO_CAPSULES).map((c) => (
          <button
            key={c.tool}
            type="button"
            disabled={busy}
            data-testid={`ai-capsule-${c.tool}`}
            className="fp2-ai-capsule"
            onClick={() => void sendPrompt(c.prompt, c.tool)}
          >
            <span>{c.icon}</span>
            <span>{c.label}</span>
          </button>
        ))}
      </div>

      {/* 对话流 */}
      <div className="fp2-ai-body" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="fp2-ai-welcome">
            <p>
              <b>佛山出海工厂专属 AI 副驾已就绪。</b>
            </p>
            <p>
              点击上方任意快捷场景，或直接用大白话提问（例如：
              <code>“按 28% 毛利算三档报价”</code> 或{" "}
              <code>“告诉新加坡客户换 PUR 封边防潮多 3 天”</code>）。
            </p>
            <div className="fp2-trusted-strip">
              ✓ 可信 AI · AI 辅助审单沟通，成本/板材/尺寸 100% 确定性引擎核定
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`fp2-ai-msg ${m.role}`}>
            {m.role === "user" ? (
              <div className="fp2-ai-bubble user">{m.text}</div>
            ) : m.error ? (
              <div className="fp2-ai-bubble error" role="alert">
                {m.error}
              </div>
            ) : (
              <div className="fp2-ai-bubble assistant" data-testid="factory-ai-reply">
                <RichAiText text={m.text} />
                {m.response && (
                  <>
                    <StructuredToolCard
                      res={m.response}
                      permissions={permissions}
                      onApplyQuote={onApplyTieredQuote}
                    />
                    <div className="fp2-trusted-strip" data-testid="factory-ai-trusted-audit">
                      <span>{m.response.trustedAudit.badge}</span>
                      {m.response.numericGuard && m.response.numericGuard.checkedCount > 0 && (
                        <span
                          className="fp2-chip-green"
                          data-testid="factory-numeric-guard-badge"
                          data-corrected={m.response.numericGuard.correctedCount}
                        >
                          {m.response.numericGuard.correctedCount > 0
                            ? `引擎数值已纠偏 (${m.response.numericGuard.correctedCount} 处)`
                            : `金额一致性校验 ✓ (${m.response.numericGuard.matchedCount}/${m.response.numericGuard.checkedCount})`}
                        </span>
                      )}
                      <em className="fp2-ai-engine-tag">
                        {m.response.mode === "llm_with_deterministic_tools"
                          ? `LLM (${m.response.model}) + 确定性引擎`
                          : "确定性离线引擎"}
                      </em>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        ))}

        {busy && (
          <div className="fp2-ai-progress" role="status">
            <span className="fp2-spinner" aria-hidden="true" />
            <span>{stepText}</span>
          </div>
        )}
      </div>

      {/* 底部输入栏 */}
      <form className="fp2-ai-inputbar" onSubmit={handleSubmit}>
        <input
          type="text"
          value={input}
          disabled={busy}
          maxLength={600}
          placeholder="输入车间问题或中文回复指令（如：换 PUR 封边多 3 天）…"
          aria-label="向工厂 AI 副驾提问"
          data-testid="factory-ai-input"
          onChange={(e) => setInput(e.target.value)}
        />
        <button
          type="submit"
          className="fp2-btn primary"
          disabled={busy || !input.trim()}
          data-testid="factory-ai-send"
        >
          发送
        </button>
      </form>
    </aside>
  );
}
