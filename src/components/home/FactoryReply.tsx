"use client";

// 工厂在线回价表单（简体中文）
import { useState } from "react";

type Line = { id: string; name: string; qty: number; size: string; target: number };

export default function FactoryReply(props: { designId: string; rfqNo: string; leadDays: number; electric?: string; lines: Line[]; existing?: { submittedAt: string } }) {
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [moq, setMoq] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ leadDays: "", deposit: "30", packaging: "", certs: "", validDays: "15", notes: "" });
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  const total = props.lines.reduce((s, l) => s + (Number(prices[l.id]) || 0) * l.qty, 0);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    setError("");
    try {
      const res = await fetch(`/api/designs/${props.designId}/quotes`, {
        method: "POST",
        body: JSON.stringify({
          rfqNo: props.rfqNo, mode: "form",
          lines: props.lines.filter((l) => Number(prices[l.id]) > 0).map((l) => ({ itemId: l.id, unitCny: Number(prices[l.id]), moq: Number(moq[l.id]) || undefined })),
          leadDays: Number(form.leadDays) || undefined, deposit: Number(form.deposit) || undefined,
          payment: form.deposit ? `${form.deposit}% 定金，余款验货后付清` : undefined,
          packaging: form.packaging, certs: form.certs, validDays: Number(form.validDays) || undefined, notes: form.notes,
          totalCny: total || undefined,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error === "No prices for the items in this RFQ." ? "请至少填写一项单价。" : j.error ?? `HTTP ${res.status}`);
      setState("done");
    } catch (err) {
      setError((err as Error).message);
      setState("idle");
    }
  }

  if (state === "done") return <section className="factory-done"><h2>已提交，谢谢！</h2><p>业主会收到逐项核对结果，如有问题会通过微信联系您。需要修改可以重新提交，以最后一次为准。</p></section>;
  return (
    <form className="factory-form" onSubmit={submit}>
      {props.existing && <p className="muted small">此询价单已于 {props.existing.submittedAt} 回价，重新提交会覆盖。</p>}
      <h2>逐项报价</h2>
      <table className="ex-table">
        <thead><tr><th>型号</th><th>品名</th><th>规格 cm</th><th>数量</th><th className="num">目标价</th><th className="num">含税出厂单价（元）</th><th className="num">起订量</th></tr></thead>
        <tbody>
          {props.lines.map((l) => (
            <tr key={l.id}>
              <td>{l.id}</td><td>{l.name}</td><td>{l.size}</td><td>{l.qty}</td><td className="num">{l.target}</td>
              <td className="num"><input type="number" min={0} step="0.01" required={false} value={prices[l.id] ?? ""} onChange={(e) => setPrices((p) => ({ ...p, [l.id]: e.target.value }))} aria-label={`${l.name} 单价`} /></td>
              <td className="num"><input type="number" min={0} value={moq[l.id] ?? ""} onChange={(e) => setMoq((p) => ({ ...p, [l.id]: e.target.value }))} aria-label={`${l.name} 起订量`} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small">合计（自动计算）：<b>¥{total.toLocaleString("en")}</b></p>
      <div className="field-grid">
        <label className="field"><span>交期（天，从收到定金起算；要求 {props.leadDays} 天内）</span><input type="number" min={1} value={form.leadDays} onChange={set("leadDays")} /></label>
        <label className="field"><span>定金比例（%）</span><input type="number" min={0} max={100} value={form.deposit} onChange={set("deposit")} /></label>
        <label className="field"><span>包装方式</span><input value={form.packaging} onChange={set("packaging")} placeholder="例如：五层瓦楞纸箱 + 护角 + 珍珠棉，石材件打木架（ISPM-15）" /></label>
        <label className="field"><span>认证 / 熏蒸证明{props.electric ? `（带电产品需要 ${props.electric}）` : ""}</span><input value={form.certs} onChange={set("certs")} placeholder="例如：Safety Mark、ISPM-15 熏蒸" /></label>
        <label className="field"><span>报价有效期（天）</span><input type="number" min={1} value={form.validDays} onChange={set("validDays")} /></label>
      </div>
      <label className="field"><span>备注</span><textarea rows={3} maxLength={600} value={form.notes} onChange={set("notes")} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn-pill primary large" disabled={state === "busy"}>{state === "busy" ? "提交中…" : "提交报价"}</button>
    </form>
  );
}
