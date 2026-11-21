// 演示入口：列出目录里的工厂和各自的工作台链接。正式环境里工作台链接由平台单独发给入驻工厂，
// 所以这个页面只在开发环境或设置了 KANSHAN_DEMO=1 时开放。
import { notFound } from "next/navigation";
import { Kanshan } from "@/components/home/Kanshan";
import { CATALOG } from "@/lib/home/catalog";
import { catalogFactories } from "@/lib/home/factoryInbox";
import { factoryToken } from "@/lib/home/store";

export const dynamic = "force-dynamic";

export default function DemoFactories() {
  if (process.env.NODE_ENV === "production" && process.env.KANSHAN_DEMO !== "1") notFound();
  const list = catalogFactories(CATALOG).sort((a, b) => b.items - a.items);
  return (
    <main className="export factory-desk">
      <header className="ex-head">
        <div className="ex-brand">
          <Kanshan mood="wave" size={72} className="ex-kanshan" alt="刘看山" />
          <div>
            <div className="muted small">看山家装 · 演示入口</div>
            <h1>工厂工作台</h1>
            <div className="muted">正式环境里，工作台链接由平台单独发给入驻工厂，业主看不到。这个页面只在开发 / 演示环境开放。</div>
          </div>
        </div>
      </header>
      <table className="ex-table">
        <thead><tr><th>工厂（示意）</th><th>产地</th><th className="num">目录款数</th><th /></tr></thead>
        <tbody>
          {list.map((f) => (
            <tr key={f.factory}>
              <td>{f.factory}</td>
              <td>{f.city}</td>
              <td className="num">{f.items}</td>
              <td className="num"><a className="btn-pill ghost" href={`/f/${factoryToken(f.factory)}`}>打开工作台</a></td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
