"use client";

// 看山工厂 AI 副驾（FactoryAiCopilot）：
// 4 大佛山出海工厂 1 键场景胶囊 + 上下文感知（当前选中的订单/询价/拼单）+ 可信 AI 审计条 + RBAC 门控一键回填报价与中英双语复制。
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type {
  AuditOverseasOrderResult,
  CalculateTieredQuoteResult,
  DraftBilingualReplyResult,
  FactoryAiCopilotResponse,
  FactoryAiStage1Event,
  FactoryAiToolName,
  OptimizeBatchNestingResult,
} from "@/lib/factoryAi";
import type { FactoryPermissions, FactoryRole } from "@/lib/factoryAuth";
import type { NumericGuardSummary, VerifiedNumericItem } from "@/lib/numericGuard";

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

const FACTORY_MONEY_PCT_RE =
  /((?:¥|￥|CNY|RMB|SGD|S\$)\s*\d[\d,]*(?:\.\d+)?(?:\s*万)?|\d[\d,]*(?:\.\d+)?\s*(?:万元|元|%)(?![A-Za-z]))/g;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightFactoryVerifiedText(text: string, guard?: NumericGuardSummary, keyPrefix = "fg"): ReactNode {
  if (!guard || guard.checkedCount <= 0 || !text) return text;
  const items: VerifiedNumericItem[] = guard.verifiedItems ?? [];
  const labelMap = new Map<string, string>();
  let re: RegExp;
  if (items.length > 0) {
    const tokens = [...new Set(items.map((x) => x.text).filter((t) => t.length >= 2))].sort(
      (a, b) => b.length - a.length,
    );
    if (!tokens.length) return text;
    for (const it of items) {
      if (!labelMap.has(it.text)) labelMap.set(it.text, it.label);
    }
    re = new RegExp(`(${tokens.map(escapeRe).join("|")})`, "g");
  } else {
    re = FACTORY_MONEY_PCT_RE;
  }

  const segs = text.split(re);
  if (segs.length <= 1) return text;
  return segs.map((seg, idx) =>
    idx % 2 === 1 && seg ? (
      <span
        key={`${keyPrefix}-${idx}`}
        data-testid="factory-numeric-guard-inline-verified"
        title={labelMap.get(seg) ? `${labelMap.get(seg)} · 确定性引擎核定` : "确定性引擎核定"}
        style={{
          textDecorationLine: "underline",
          textDecorationStyle: "dotted",
          textDecorationColor: "#059669",
          textDecorationThickness: "2px",
          textUnderlineOffset: "3px",
          background: "rgba(16, 185, 129, 0.08)",
          borderRadius: "3px",
          padding: "0 2px",
          cursor: "help",
        }}
      >
        {seg}
      </span>
    ) : (
      <Fragment key={`${keyPrefix}-${idx}`}>{seg}</Fragment>
    ),
  );
}

/** 将 AI 回复中的 **加粗** 片段渲染为原生 <strong>，并为通过确定性引擎核验的金额/百分比加绿线提示 */
function RichAiText({ text, guard }: { text: string; guard?: NumericGuardSummary }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <div className="fp2-ai-reply-text">
      {parts.map((part, i) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <strong key={i}>{highlightFactoryVerifiedText(part.slice(2, -2), guard, `b${i}`)}</strong>
        ) : (
          <span key={i}>{highlightFactoryVerifiedText(part, guard, `s${i}`)}</span>
        ),
      )}
    </div>
  );
}

function FactoryNumericGuardStrip({ response }: { response: FactoryAiCopilotResponse }) {
  const [showDiff, setShowDiff] = useState(false);
  const ng = response.numericGuard;
  const detMsText =
    typeof response.deterministicMs === "number" ? ` · ${Math.max(1, response.deterministicMs)}ms` : "";
  const engineLabel =
    response.mode === "llm_with_deterministic_tools"
      ? `确定性引擎核算 · AI 已润色${detMsText}`
      : `确定性引擎直出${detMsText}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <div className="fp2-trusted-strip" data-testid="factory-ai-trusted-audit">
        <span>{response.trustedAudit.badge}</span>
        {ng && ng.checkedCount > 0 && (
          ng.correctedCount > 0 ? (
            <button
              type="button"
              className="fp2-chip-green"
              data-testid="factory-numeric-guard-badge"
              data-corrected={ng.correctedCount}
              aria-expanded={showDiff}
              onClick={() => setShowDiff((v) => !v)}
              style={{
                cursor: "pointer",
                border: "1px solid rgba(5, 150, 105, 0.35)",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <span>🛡 已由确定性引擎自动纠偏 {ng.correctedCount} 处</span>
              <span>{showDiff ? "▴" : "▾"}</span>
            </button>
          ) : (
            <span
              className="fp2-chip-green"
              data-testid="factory-numeric-guard-badge"
              data-corrected={0}
              title="所有金额、毛利率与板材数量均已通过确定性引擎核定"
            >
              确定性引擎核验 ✓ ({ng.matchedCount}/{ng.checkedCount})
            </span>
          )
        )}
        <em
          className="fp2-ai-engine-tag"
          data-testid="factory-ai-mode-badge"
          title={response.mode === "llm_with_deterministic_tools" ? `润色模型：${response.model}` : "纯确定性模板直出"}
        >
          {engineLabel}
        </em>
      </div>
      {showDiff && ng?.mismatches && ng.mismatches.length > 0 && (
        <div
          data-testid="factory-numeric-guard-diff-panel"
          style={{
            border: "1px solid rgba(5, 150, 105, 0.28)",
            background: "#f0fdf4",
            borderRadius: "8px",
            padding: "8px 10px",
            fontSize: "12px",
            display: "flex",
            flexDirection: "column",
            gap: "4px",
          }}
        >
          {ng.mismatches.map((mm, idx) => (
            <div key={idx} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
              <strong style={{ color: "#111827" }}>{mm.label}</strong>
              <span style={{ color: "#6b7280" }}>原输出</span>
              <span
                style={{
                  color: "#b91c1c",
                  background: "rgba(239, 68, 68, 0.1)",
                  padding: "1px 5px",
                  borderRadius: "4px",
                  textDecoration: "line-through",
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                }}
              >
                {mm.found}
              </span>
              <span style={{ color: "#059669", fontWeight: 700 }}>→</span>
              <span style={{ color: "#6b7280" }}>引擎核定值</span>
              <span
                style={{
                  color: "#047857",
                  background: "rgba(16, 185, 129, 0.16)",
                  padding: "1px 6px",
                  borderRadius: "4px",
                  fontWeight: 700,
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                }}
              >
                {mm.expected}
              </span>
            </div>
          ))}
        </div>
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
          <b>{a.auditTitle || `审单风险清单 · ${a.destinationName}`}</b>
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
    const isCnQuote = q.fulfillmentMode === "domestic_cn";
    return (
      <div className="fp2-ai-struct" data-testid="ai-result-quote">
        <div className="fp2-ai-struct-head">
          <b>{isCnQuote ? `国内直发三档团购报价试算（目标毛利 ${q.targetMarginPct}%）` : `三档拼单阶梯报价试算（目标毛利 ${q.targetMarginPct}%）`}</b>
          <span className="fp2-mono fp2-muted-xs">预估 {q.estimatedSheets} 张大板</span>
        </div>
        <div className="fp2-ai-cost-strip">
          <span>板材 {yuan(q.costBreakdown.boardCostCny)}</span>
          <span>五金 {yuan(q.costBreakdown.hardwareCostCny)}</span>
          <span>PUR封边 {yuan(q.costBreakdown.edgeBandingCny)}</span>
          <span>CNC人工 {yuan(q.costBreakdown.cncLaborCny)}</span>
          {isCnQuote ? (
            <>
              <span>防撞打包+专线入户 {yuan(q.costBreakdown.domesticPackAndLogisticsCny ?? 0)}</span>
              <span>上门安装 {yuan(q.costBreakdown.domesticInstallCny ?? 0)}</span>
            </>
          ) : (
            <span>出口木架 {yuan(q.costBreakdown.exportCrateCny)}</span>
          )}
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
    const isCnNest = n.fulfillmentMode === "domestic_cn";
    return (
      <div className="fp2-ai-struct" data-testid="ai-result-nesting">
        <div className="fp2-ai-struct-head">
          <b>{isCnNest ? "多单同色合单套料 & 国内专车配载方案" : "多单同色合单套料 & 装柜方案"}</b>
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
            <small>{isCnNest ? "推荐货车车型" : "推荐柜型"}</small>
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
  const isCnReply = Boolean(b.isDomesticMode || !b.englishReply?.trim());
  return (
    <div className="fp2-ai-struct" data-testid="ai-result-bilingual">
      <div className="fp2-ai-struct-head">
        <b>{isCnReply ? "国内直发专业业主沟通话术" : "中英双语海外客商回复"}</b>
        <button
          type="button"
          className="fp2-btn secondary sm"
          onClick={async () => {
            const copyPayload = isCnReply ? b.chineseReply : `${b.chineseReply}\n\n---\n\n${b.englishReply}`;
            await navigator.clipboard.writeText(copyPayload).catch(() => {});
            setCopiedEn(true);
            setTimeout(() => setCopiedEn(false), 1800);
          }}
        >
          {copiedEn ? "已复制消息 ✓" : isCnReply ? "📋 复制中文回复" : "📋 复制双语回复"}
        </button>
      </div>
      <div className="fp2-bilingual-box">
        <small>{isCnReply ? "国内直发业主确认版（无内部成本）" : "中文确认版"}</small>
        <p>{b.chineseReply}</p>
      </div>
      {!isCnReply && (
        <div className="fp2-bilingual-box en" data-testid="ai-bilingual-en-box">
          <small>English Customer Reply</small>
          <p>{b.englishReply}</p>
        </div>
      )}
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
  const abortRef = useRef<AbortController | null>(null);

  // 关闭抽屉或卸载时立即中止进行中的上游 AI 请求
  useEffect(() => {
    if (!open && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setBusy(false);
      setStepText("");
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, []);

  async function sendPrompt(prompt: string, explicitTool?: FactoryAiToolName) {
    const clean = prompt.trim();
    if (!clean && !explicitTool) return;

    // 取消前一个尚未结束的请求，避免并发乱序回写
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    const userId = `u_${Date.now()}`;
    const assistantId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setMessages((prev) => [
      ...prev,
      { id: userId, role: "user", text: clean || explicitTool || "执行工厂 AI 分析" },
    ]);
    setBusy(true);
    setStepText("步骤 1/2：确定性工厂引擎核定板材、成本与出口规范…");

    try {
      const payload: Record<string, unknown> = {
        message: clean,
        stream: true,
        ...(explicitTool ? { tool: explicitTool } : {}),
        ...(contextTarget.kind === "order" && contextTarget.id ? { orderId: contextTarget.id } : {}),
        ...(contextTarget.kind === "rfq" && contextTarget.id ? { rfqNo: contextTarget.id } : {}),
        ...(contextTarget.kind === "group" && contextTarget.id ? { groupId: contextTarget.id } : {}),
        ...(explicitTool === "draft_bilingual_reply" ? { bossNote: clean } : {}),
      };
      const res = await fetch("/api/factory/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream, application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const ct = res.headers.get("content-type") ?? "";
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      }

      if (ct.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let createdBubble = false;

        const upsertAssistant = (updater: (cur: ChatEntry | null) => ChatEntry) => {
          setMessages((prev) => {
            const idx = prev.findIndex((m) => m.id === assistantId);
            if (idx === -1) return [...prev, updater(null)];
            const next = [...prev];
            next[idx] = updater(next[idx]);
            return next;
          });
        };

        const handleSseBlock = (block: string) => {
          let eventName = "message";
          const dataLines: string[] = [];
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
          }
          if (!dataLines.length) return;
          const rawData = dataLines.join("\n");
          let parsed: unknown;
          try {
            parsed = JSON.parse(rawData);
          } catch {
            return;
          }
          if (eventName === "tool_result") {
            const stage1 = parsed as FactoryAiStage1Event;
            createdBubble = true;
            setStepText(
              stage1.willStreamLlm
                ? `步骤 2/2：确定性核算完成（${stage1.deterministicMs}ms），AI 正在流式生成车间建议…`
                : "确定性核算完成，正在整理车间指导建议…",
            );
            const partialResponse: FactoryAiCopilotResponse = {
              ok: true,
              toolUsed: stage1.toolUsed,
              mode: "deterministic_offline",
              model: stage1.willStreamLlm ? "streaming" : "deterministic-engine-v2",
              reply: "",
              toolResult: stage1.toolResult,
              deterministicMs: stage1.deterministicMs,
              trustedAudit: stage1.trustedAudit,
            };
            upsertAssistant(() => ({
              id: assistantId,
              role: "assistant",
              text: "",
              response: partialResponse,
            }));
          } else if (eventName === "delta") {
            const deltaText = (parsed as { text?: string })?.text ?? "";
            if (!deltaText) return;
            createdBubble = true;
            upsertAssistant((cur) => ({
              id: assistantId,
              role: "assistant",
              text: `${cur?.text ?? ""}${deltaText}`,
              response: cur?.response,
            }));
          } else if (eventName === "done") {
            const data = parsed as FactoryAiCopilotResponse;
            createdBubble = true;
            upsertAssistant(() => ({
              id: assistantId,
              role: "assistant",
              text: data.reply,
              response: data,
            }));
          } else if (eventName === "error") {
            const msg = (parsed as { error?: string })?.error || "AI 副驾生成失败";
            upsertAssistant(() => ({
              id: assistantId,
              role: "assistant",
              text: "",
              error: msg,
            }));
          }
        };

        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() ?? "";
          for (const block of blocks) {
            if (block.trim()) handleSseBlock(block);
          }
        }
        if (buffer.trim()) handleSseBlock(buffer);
        if (!createdBubble && !controller.signal.aborted) {
          throw new Error("AI 副驾未返回有效响应。");
        }
      } else {
        const j = await res.json().catch(() => ({}));
        const data = j as FactoryAiCopilotResponse;
        setMessages((prev) => [
          ...prev,
          { id: assistantId, role: "assistant", text: data.reply, response: data },
        ]);
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError" || controller.signal.aborted) {
        return;
      }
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
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
        setStepText("");
      }
    }
  }

  useEffect(() => {
    if (open && pendingTrigger) {
      const isCnDest = String(contextTarget.dest ?? "").trim().toUpperCase() === "CN";
      const capsules = isCnDest ? SCENARIO_CAPSULES_CN : SCENARIO_CAPSULES;
      const preset = capsules.find((c) => c.tool === pendingTrigger.tool);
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
                <RichAiText text={m.text} guard={m.response?.numericGuard} />
                {m.response && (
                  <>
                    <StructuredToolCard
                      res={m.response}
                      permissions={permissions}
                      onApplyQuote={onApplyTieredQuote}
                    />
                    <FactoryNumericGuardStrip response={m.response} />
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
