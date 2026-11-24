// Playwright 全局初始化：使用独立临时数据库 /tmp/kanshan-e2e.db 写入演示数据，
// 并将动态生成的工厂工作台链接、回价链接与演示方案 ID 写入 /tmp/kanshan-e2e-meta.json 供用例读取。
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const E2E_DB = process.env.KANSHAN_DB || "/tmp/kanshan-e2e.db";
export const E2E_META_PATH = "/tmp/kanshan-e2e-meta.json";

export type E2eMeta = {
  mulinDeskPath: string;
  acceptedReplyPath: string;
  openReplyPath: string;
  demoHomeId: string;
  demoDesignId: string;
  estateId: string;
};

export default async function globalSetup() {
  const cwd = process.cwd();
  const env = { ...process.env, KANSHAN_DB: E2E_DB, RATE_LIMIT: "0" };
  execFileSync("npx", ["tsx", path.join(cwd, "scripts/seed-factory-demo.ts")], { cwd, env, stdio: "pipe" });

  // 通过子进程读取刚刚生成的演示数据元信息（避免在 Playwright 打包上下文里直接引入 node:sqlite）
  const out = execFileSync(
    "npx",
    [
      "tsx",
      "-e",
      `
      import * as store from "./src/lib/home/store";
      import { loadFactoryDesk } from "./src/lib/home/factoryDesk";
      (async () => {
        const factory = "Shunde Mulin Furniture";
        const mulinDeskPath = "/f/" + store.factoryToken(factory);
        const desk = await loadFactoryDesk(factory);
        const accepted = desk.rfqs.find((r) => r.status === "accepted");
        const open = desk.rfqs.find((r) => r.status === "new");
        const homes = await store.listHomes();
        const demoHome = homes.find((h) => h.name.includes("三代同堂"));
        const designs = demoHome ? await store.homeDesigns(demoHome.id) : [];
        console.log(JSON.stringify({
          mulinDeskPath,
          acceptedReplyPath: accepted ? "/q/" + accepted.token : "",
          openReplyPath: open ? "/q/" + open.token : "",
          demoHomeId: demoHome?.id ?? "",
          demoDesignId: designs[0]?.id ?? "",
          estateId: "sg-tengah-a",
        }));
      })();
      `,
    ],
    { cwd, env, encoding: "utf8" },
  );
  const line = out.trim().split("\n").pop()!;
  const meta = JSON.parse(line) as E2eMeta;
  if (!meta.mulinDeskPath || !meta.acceptedReplyPath || !meta.demoHomeId || !meta.demoDesignId) {
    throw new Error(`E2E globalSetup failed to resolve seeded metadata: ${line}`);
  }
  fs.writeFileSync(E2E_META_PATH, JSON.stringify(meta, null, 2), "utf8");
}
